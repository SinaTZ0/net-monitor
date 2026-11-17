import { generateKeyPairSync } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import type { Logger } from "pino";
import ssh2 from "ssh2";
import type { Server, ServerChannel } from "ssh2";

import type { Database } from "#/db/client.server";
import { device, link } from "#/db/schema";
import type { SshCredentials } from "#/orpc/config/ssh.server";
import {
  readSimConfig,
  readSimExtras,
  readSimStartup,
  saveSimConfig,
  showRunningConfig,
  showStartupConfig,
  showVersion,
  writeSimConfig,
  writeSimExtras,
} from "#/sim/config.server";
import { SimConfigSession, showAccessLists, showSnmpUsers } from "#/sim/ios-config";
import { nextSimArpRead, simArpTable } from "#/sim/arp-table";
import { simMacTable } from "#/sim/mac-table";
import { reachableDevices } from "#/sim/network";
import { longPortName, simCdpOf } from "#/sim/snmp-model";
import type { SimCdpNeighbor } from "#/sim/snmp-model";
import { SIM_ADMIN, SIM_SSH_BASE_PORT, SIM_UNLISTED, simAddressTarget, simUnlisted } from "#/sim/ssh-target";
import { readSimOutages, readSimState } from "#/sim/state.server";
import { changeLines, failedLines, loginLines, sendSimSyslog } from "#/sim/syslog.server";

/*===== Simulated SSH Servers =====*/
// The simulated switches answer SSH (PLAN.md 6): one ssh2 server per device, on 127.0.0.1, port `SIM_SSH_BASE_PORT +
// device id` (`simSshTarget`), offering only the old algorithms IOS 15.0 does. A device added later gets its server
// within a few seconds. A switch `pnpm sim` turned off (or one behind it) drops the connection.
//
// Accounts: `SIM_ADMIN` on every switch (an admin's own, for the setup page), the archive's account
// (`SWITCH_SSH_USER` / `SWITCH_SSH_PASSWORD`) on every switch already set up and on any the setup page gave it to, and
// any other account typed in the shell. Each login is logged as syslog the way a switch would.
//
// `exec` answers one command: `show running-config` prints `.sim/configs/<name>.cfg`, `show startup-config`
// `<name>.startup.cfg`, plus `show version`, `show ip access-lists`, `show snmp user`, `show mac address-table`
// (`src/sim/mac-table.ts`), `show ip arp` (`src/sim/arp-table.ts`) and `write memory`. A `shell`
// also takes `configure terminal` and the lines of `SimConfigSession` (`src/sim/ios-config.ts`); leaving it sends the
// commands and `CONFIG_I` as syslog, as the archive's `log config` would.
//
// The switches no device row lists yet (`SIM_UNLISTED`) answer on their own ports, always on, for a range of
// addresses to find; once added they are served as devices too.
//
// Every switch shares one host key, except one `pnpm sim ssh rekey` gave a key of its own (as a replaced switch would
// have): the archive then refuses it until an admin trusts the new key.

const HOST_KEY_FILE = ".sim/ssh_host_rsa_key";
export const switchHostKeyFile = (name: string) => `.sim/ssh_host_keys/${name}`;

/** IOS 15.0 on a 2960 (s_111, 2026-11-16): the archive's client must still speak these. */
const IOS_ALGORITHMS = {
  kex: ["diffie-hellman-group14-sha1" as const],
  serverHostKey: ["ssh-rsa" as const],
  cipher: ["aes128-cbc" as const],
  hmac: ["hmac-sha1" as const],
  compress: ["none" as const],
};

/** A new RSA host key, written to `path` (PEM, PKCS#1, as ssh2 reads it). */
export async function writeHostKey(path: string): Promise<string> {
  const { privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs1", format: "pem" },
    publicKeyEncoding: { type: "pkcs1", format: "pem" },
  });
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, privateKey, { mode: 0o600 });
  return privateKey;
}

/** The switch's own key if `rekey` gave it one, else the shared key (made on first use), kept between runs. */
async function hostKey(name: string): Promise<string> {
  try {
    return await readFile(switchHostKeyFile(name), "utf8");
  } catch {
    try {
      return await readFile(HOST_KEY_FILE, "utf8");
    } catch {
      return writeHostKey(HOST_KEY_FILE);
    }
  }
}

/** Whether the switch answers now: neither it nor a device between it and the core is off. */
async function isOn({ id, devices }: { id: number; devices: { id: number; name: string; parentId: number | null }[] }) {
  // An unlisted switch (a negative id) is in no tree to be cut off from.
  if (id < 0) return true;
  const [state, outages] = await Promise.all([readSimState(), readSimOutages()]);
  const now = Date.now();
  const off = new Set([
    ...state.off,
    ...Object.entries(outages)
      .filter(([, until]) => Date.parse(until) > now)
      .map(([name]) => name),
  ]);
  return reachableDevices({ devices, off }).has(id);
}

type SimDevice = {
  id: number;
  name: string;
  /** Unlisted switches have none; `show ip arp` lists hosts on a core only. */
  kind?: string;
  address: string;
  parentId: number | null;
  model: string | null;
};

/** How often new devices are looked for, to give them a server. */
const REFRESH_MS = 5000;

export async function startSimulatedSsh({
  db,
  credentials,
  log,
}: {
  db: Database;
  credentials: SshCredentials;
  log: Logger;
}): Promise<{ stop: () => void }> {
  const servers = new Map<number, Server>();
  let devices: SimDevice[] = [];

  /** Whether the account may sign in: the admin's anywhere, the archive's where the switch has it. */
  const accepts = async ({ entry, username, password }: { entry: SimDevice; username: string; password: string }) => {
    if (username === SIM_ADMIN.username && password === SIM_ADMIN.password) return true;
    const extras = await readSimExtras(entry.name);
    if (extras.accounts[username] !== undefined) return extras.accounts[username] === password;
    if (username !== credentials.username || password !== credentials.password) return false;
    // A listed device is monitored, so it has the archive's account; an unlisted one has it if it was set up by hand.
    return simUnlisted(entry.address)?.monitorAccount ?? true;
  };

  /** The switch's CDP neighbours as the network is now: links and devices change while the simulation runs. */
  const cdpOf = async (name: string) => {
    const [rows, links] = await Promise.all([
      db
        .select({
          id: device.id,
          name: device.name,
          kind: device.kind,
          address: device.mgmtIp,
          model: device.model,
          parentId: device.parentDeviceId,
        })
        .from(device),
      db
        .select({
          aDeviceId: link.aDeviceId,
          aPort: link.aPort,
          bDeviceId: link.bDeviceId,
          bPort: link.bPort,
          bLabel: link.bLabel,
          members: link.members,
        })
        .from(link),
    ]);
    return simCdpOf({ devices: rows, links, name });
  };

  /**
   * The device's `show ip arp`: a core lists the hosts on the switches it is the nearest core above (itself included)
   * and their management addresses; any other device only its own address.
   */
  const arpOf = async (entry: SimDevice) => {
    const byId = new Map(devices.map((row) => [row.id, row]));
    const coreOf = (row: SimDevice) => {
      const seen = new Set<number>();
      for (
        let current: SimDevice | undefined = row;
        current && !seen.has(current.id);
        current = byId.get(current.parentId ?? -1)
      ) {
        seen.add(current.id);
        if (current.kind === "core") return current.id;
      }
      return null;
    };
    const under = entry.kind === "core" ? devices.filter((row) => coreOf(row) === entry.id) : [entry];
    const withConfig = under.filter((row) => row.kind === "switch" || row.kind === "core");
    const [{ plugs, duplicateIps }, switches] = await Promise.all([
      readSimState(),
      Promise.all(withConfig.map(async (row) => ({ ...row, config: await readSimConfig(row) }))),
    ]);
    return simArpTable({
      core: entry,
      switches,
      others: under.filter((row) => !withConfig.includes(row)),
      plugs,
      duplicates: entry.kind === "core" ? duplicateIps : [],
      read: nextSimArpRead(entry.name),
    });
  };

  const serve = async ({ entry, port }: { entry: SimDevice; port: number }) => {
    const key = await hostKey(entry.name);
    const ref = { name: entry.name, address: entry.address };
    const cdp = () => cdpOf(entry.name);
    const arp = () => arpOf(entry);
    const server = new ssh2.Server({ hostKeys: [key], algorithms: IOS_ALGORITHMS }, (client, info) => {
      const from = info.ip.replace(/^::ffff:/, "");
      let user = "";
      client.on("error", () => {});
      // A switch that is off doesn't answer: drop the connection as soon as that's known.
      void isOn({ id: entry.id, devices }).then(
        (on) => on || client.end(),
        () => client.end(),
      );
      client.on("authentication", (context) => {
        void (async () => {
          if (!(await isOn({ id: entry.id, devices }))) return client.end();
          if (context.method !== "password") return context.reject(["password"]);
          if (await accepts({ entry, username: context.username, password: context.password })) {
            user = context.username;
            context.accept();
            await sendSimSyslog({ address: entry.address, lines: loginLines({ user: context.username, from }) });
          } else {
            context.reject(["password"]);
            await sendSimSyslog({
              address: entry.address,
              lines: failedLines({ user: context.username, from, attempts: 1 }),
            });
          }
        })().catch((error: unknown) => log.warn({ err: error, device: entry.name }, "simulated SSH login failed"));
      });
      client.on("ready", () => {
        client.on("session", (acceptSession) => {
          const session = acceptSession();
          session.on("pty", (accept) => accept?.());
          session.on("exec", (acceptExec, _reject, request) => {
            const stream = acceptExec();
            void (async () => {
              stream.write(await execCommand({ entry, ref, cdp, arp, command: request.command.trim(), user }));
              stream.exit(0);
              stream.end();
            })().catch(() => stream.end());
          });
          session.on("shell", (acceptShell) => {
            runShell({ stream: acceptShell(), entry, ref, cdp, arp, user, from, log });
          });
        });
      });
    });
    server.on("error", (error: Error) => log.warn({ err: error, device: entry.name }, "simulated SSH server failed"));
    server.listen(port, "127.0.0.1");
    servers.set(entry.id, server);
  };

  /*------ Devices, Now and Later ------*/
  const refresh = async () => {
    devices = await db
      .select({
        id: device.id,
        name: device.name,
        kind: device.kind,
        address: device.mgmtIp,
        parentId: device.parentDeviceId,
        model: device.model,
      })
      .from(device);
    for (const entry of devices) {
      if (!servers.has(entry.id)) await serve({ entry, port: SIM_SSH_BASE_PORT + entry.id });
    }
  };
  await refresh();
  // Served from the start and kept: the address answers the same before and after it is added.
  for (const [index, { name, address, model }] of SIM_UNLISTED.entries()) {
    const target = simAddressTarget(address)!;
    await serve({ entry: { id: -(index + 1), name, address, parentId: null, model }, port: target.port });
  }
  const timer = setInterval(() => {
    refresh().catch((error: unknown) => log.warn({ err: error }, "simulated SSH refresh failed"));
  }, REFRESH_MS);

  log.info({ switches: servers.size }, "simulated SSH servers listening");
  return {
    stop: () => {
      clearInterval(timer);
      for (const server of servers.values()) server.close();
    },
  };
}

/*===== Commands =====*/
const INVALID = "                ^\r\n% Invalid input detected at '^' marker.\r\n\r\n";
const crlf = (text: string) => text.replaceAll("\r\n", "\n").replaceAll("\n", "\r\n");

/** What the switch prints for one exec-mode command. */
async function execCommand({
  entry,
  ref,
  cdp,
  arp,
  command,
  user,
}: {
  entry: SimDevice;
  ref: { name: string; address: string };
  cdp: () => Promise<SimCdpNeighbor[]>;
  /** `show ip arp` (`src/sim/arp-table.ts`). */
  arp: () => Promise<string>;
  command: string;
  user: string;
}): Promise<string> {
  if (/^show running-config( view full)?$/.test(command)) {
    return showRunningConfig({ config: await readSimConfig(ref), user: user || "admin" });
  }
  if (command === "show startup-config") return showStartupConfig({ config: await readSimStartup(ref) });
  if (command === "show version") return showVersion({ name: entry.name, model: entry.model, osVersion: null });
  const lists = /^show (?:ip )?access-lists(?: (\S+))?$/.exec(command);
  if (lists) {
    const text = showAccessLists({
      config: await readSimConfig(ref),
      extras: await readSimExtras(entry.name),
      name: lists[1],
    });
    return crlf(text ? `${text}\n` : "");
  }
  if (command === "show snmp user") return crlf(showSnmpUsers(await readSimExtras(entry.name)));
  if (command === "show cdp neighbors detail") return crlf(showCdpDetail(await cdp()));
  if (/^show (ip )?arp$/.test(command)) return arp();
  if (/^show mac[ -]address-table( dynamic)?$/.test(command)) {
    const { plugs } = await readSimState();
    return simMacTable({ name: entry.name, config: await readSimConfig(ref), plugs });
  }
  if (command === "show clock") return crlf(`*${new Date().toUTCString()}\n`);
  if (command === "write memory" || command === "write") {
    await saveSimConfig(ref);
    return crlf("Building configuration...\n[OK]\n");
  }
  if (/^terminal (length|width) \d+$/.test(command)) return "";
  // Sends the switch's log messages to this session on IOS; the simulation's go to syslog only.
  if (command === "terminal monitor" || command === "terminal no monitor") return "";
  return INVALID;
}

/** `show cdp neighbors detail` as IOS 15.0 prints it, the lines the monitor reads and little else. */
const showCdpDetail = (neighbors: SimCdpNeighbor[]) =>
  neighbors
    .map((entry) =>
      [
        "-------------------------",
        `Device ID: ${entry.deviceId}`,
        "Entry address(es): ",
        `  IP address: ${entry.address}`,
        `Platform: ${entry.platform},  Capabilities: Switch IGMP `,
        `Interface: ${longPortName(entry.localPort)},  Port ID (outgoing port): ${entry.port}`,
        "Holdtime : 150 sec",
        "",
      ].join("\n"),
    )
    .join("\n");

/** An interactive shell: exec mode, and configuration mode after `configure terminal`. */
function runShell({
  stream,
  entry,
  ref,
  cdp,
  arp,
  user,
  from,
  log,
}: {
  stream: ServerChannel;
  entry: SimDevice;
  ref: { name: string; address: string };
  cdp: () => Promise<SimCdpNeighbor[]>;
  /** `show ip arp` (`src/sim/arp-table.ts`). */
  arp: () => Promise<string>;
  user: string;
  from: string;
  log: Logger;
}) {
  let config: SimConfigSession | null = null;
  let pending = "";
  let confirming = false;
  let busy = Promise.resolve();
  const hostname = async () => /^hostname (\S+)$/m.exec(await readSimConfig(ref))?.[1] ?? entry.name;
  const prompt = async () => `${await hostname()}${config ? `(${config.prompt})` : ""}#`;

  /** Leaving configuration mode: what was typed goes to syslog, as `archive log config` sends it. */
  const leave = async () => {
    const session = config;
    config = null;
    if (!session || session.typed.length === 0) return;
    const lines = changeLines({ user, from, commands: session.typed }).filter(
      (line) => !line.tag.startsWith("SEC_LOGIN"),
    );
    await sendSimSyslog({ address: entry.address, lines });
  };

  const handle = async (line: string) => {
    const command = line.trim();
    if (confirming) {
      confirming = false;
      stream.write(`\r\n${await prompt()}`);
      return;
    }
    if (config) {
      const result = config.type(command);
      await writeSimConfig({ name: entry.name, config: config.config });
      await writeSimExtras({ name: entry.name, extras: config.extras });
      if (result === "end") {
        await leave();
        stream.write(`\r\n${await prompt()}`);
        return;
      }
      if (result.output) stream.write(`\r\n${crlf(result.output)}`);
      if (result.confirm) {
        confirming = true;
        stream.write("[confirm]");
        return;
      }
      stream.write(`\r\n${await prompt()}`);
      return;
    }
    if (command === "configure terminal" || command === "conf t") {
      // Made before the change if it doesn't exist yet, so the change shows as unsaved.
      await readSimStartup(ref);
      config = new SimConfigSession(await readSimConfig(ref), await readSimExtras(entry.name));
      stream.write("\r\nEnter configuration commands, one per line.  End with CNTL/Z.");
      stream.write(`\r\n${await prompt()}`);
      return;
    }
    if (command === "exit" || command === "logout") {
      stream.exit(0);
      stream.end();
      return;
    }
    const output = command === "" ? "" : await execCommand({ entry, ref, cdp, arp, command, user });
    stream.write(`\r\n${output.replace(/(\r\n)+$/, "")}${output ? "\r\n" : ""}${await prompt()}`);
  };

  stream.on("data", (chunk: Buffer) => {
    // A person's terminal (`terminal.open`) sends arrow keys and the like as escape sequences: not part of a command.
    // eslint-disable-next-line no-control-regex
    for (const char of chunk.toString("utf8").replaceAll(/\x1b(?:\[[\d;]*[A-Za-z~]|O[A-Za-z])/g, "")) {
      if (char === "\x7f" || char === "\b") {
        if (pending === "") continue;
        pending = pending.slice(0, -1);
        stream.write("\b \b");
        continue;
      }
      if (char === "\x03") {
        // Ctrl+C drops the line typed so far.
        pending = "";
        void prompt().then((text) => stream.write(`\r\n${text}`));
        continue;
      }
      if (char === "\r" || char === "\n") {
        if (char === "\n" && pending === "" && !confirming) continue;
        const line = pending;
        pending = "";
        busy = busy
          .then(() => handle(line))
          .catch((error: unknown) => log.warn({ err: error }, "simulated shell failed"));
      } else {
        pending += char;
        // Echo, as a terminal would.
        stream.write(char);
      }
    }
  });
  stream.on("close", () => void leave());
  void prompt().then((text) => stream.write(`\r\n${text}`));
}
