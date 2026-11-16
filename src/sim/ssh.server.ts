import { generateKeyPairSync } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import type { Logger } from "pino";
import ssh2 from "ssh2";
import type { Server } from "ssh2";

import type { Database } from "#/db/client.server";
import { device } from "#/db/schema";
import type { SshCredentials } from "#/orpc/config/ssh.server";
import { readSimConfig, readSimStartup, showRunningConfig, showStartupConfig } from "#/sim/config.server";
import { reachableDevices } from "#/sim/network";
import { SIM_SSH_BASE_PORT } from "#/sim/ssh-target";
import { readSimOutages, readSimState } from "#/sim/state.server";
import { failedLines, loginLines, sendSimSyslog } from "#/sim/syslog.server";

/*===== Simulated SSH Servers =====*/
// The simulated switches answer the config archive's SSH (PLAN.md 6): one ssh2 server per switch with `sshEnabled`, on
// 127.0.0.1, port `SIM_SSH_BASE_PORT + device id` (`simSshTarget`), offering only the old algorithms IOS 15.0 does.
// They take the archive's account (`SWITCH_SSH_USER` / `SWITCH_SSH_PASSWORD`), log the login as syslog the way a switch
// would, and print `.sim/configs/<name>.cfg` for `show running-config` (and `<name>.startup.cfg` for
// `show startup-config`). A switch `pnpm sim` turned off (or one behind it) drops the connection.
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

export async function startSimulatedSsh({
  db,
  credentials,
  log,
}: {
  db: Database;
  credentials: SshCredentials;
  log: Logger;
}): Promise<{ stop: () => void }> {
  const devices = await db
    .select({
      id: device.id,
      name: device.name,
      address: device.mgmtIp,
      parentId: device.parentDeviceId,
      sshEnabled: device.sshEnabled,
    })
    .from(device);
  const servers: Server[] = [];

  for (const entry of devices.filter((candidate) => candidate.sshEnabled)) {
    const key = await hostKey(entry.name);
    const server = new ssh2.Server({ hostKeys: [key], algorithms: IOS_ALGORITHMS }, (client, info) => {
      const from = info.ip.replace(/^::ffff:/, "");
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
          if (context.username === credentials.username && context.password === credentials.password) {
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
          session.on("exec", (acceptExec, _reject, request) => {
            const stream = acceptExec();
            void (async () => {
              const command = request.command.trim();
              if (/^show running-config( view full)?$/.test(command)) {
                const config = await readSimConfig({ name: entry.name, address: entry.address });
                stream.write(showRunningConfig({ config, user: "admin" }));
              } else if (command === "show startup-config") {
                const config = await readSimStartup({ name: entry.name, address: entry.address });
                stream.write(showStartupConfig({ config }));
              } else {
                stream.write("                ^\r\n% Invalid input detected at '^' marker.\r\n\r\n");
              }
              stream.exit(0);
              stream.end();
            })().catch(() => stream.end());
          });
        });
      });
    });
    server.on("error", (error: Error) => log.warn({ err: error, device: entry.name }, "simulated SSH server failed"));
    server.listen(SIM_SSH_BASE_PORT + entry.id, "127.0.0.1");
    servers.push(server);
  }
  log.info({ switches: servers.length }, "simulated SSH servers listening");
  return {
    stop: () => {
      for (const server of servers) server.close();
    },
  };
}
