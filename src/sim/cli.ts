import { rm } from "node:fs/promises";

import { asc, eq } from "drizzle-orm";

import { db } from "#/db/client.server";
import { shortPortName } from "#/lib/port-names";
import { env } from "#/env.server";
import { device, deviceStatus, link } from "#/db/schema";
import { readSimOutages, readSimState, writeSimState } from "#/sim/state.server";
import { changeSimConfig, readSimExtras, saveSimConfig, writeSimExtras } from "#/sim/config.server";
import { switchHostKeyFile, writeHostKey } from "#/sim/ssh.server";
import {
  capturedLines,
  changeCommands,
  changeLines,
  failedLines,
  loginLines,
  portLines,
  sendSimSyslog,
} from "#/sim/syslog.server";
import type { SimState } from "#/sim/network";

/*===== pnpm sim =====*/
// Drives the simulated network (PLAN.md 6, README.md → Simulated Network) while `pnpm collector:sim` runs. Changes
// land in `.sim/state.json`, which the collector reads every round, so they show on the map within a ping round (and
// as a state change after the state machine's 3 misses or 2 answers).

const USAGE = `Usage: pnpm sim [command]

  (none)                  every device: switched on or off, and its state in the database
  off <device>...         switch devices off; everything behind them stops answering too
  on <device>... | all    switch them back on
  loss <percent>          the chance that any one ping goes unanswered (flaps)
  chaos on|off            now and then a random device goes off by itself for 30 s to 5 min
  burst <switch> [mbps] [minutes]
                          a large file copy to a user on the switch (600 Mbps for 5 minutes by default),
                          carried by every link between it and the core
  burst off               stop every burst
  snmp off <switch>...    the switch answers ping but not SNMP: degraded after ~2 minutes
  snmp on <switch>... | all
  plug <switch> <port> hub|vms|phone
                          put a hub (4 PCs), a PC with 2 virtual machines, or an IP phone with a PC behind the
                          port, for the hub finder; its next read (every 30 min, or "Read now") finds it
  plug <switch> <port> off | plug off
                          take one away, or all of them
  reset                   everything on, no loss, no chaos, no bursts, nothing plugged

  syslog login <switch> [user] [from]       a successful SSH login (admin from 192.168.1.10 by default)
  syslog fail <switch> [user] [from] [n]    n failed attempts (1), two log lines each, as SSH clients make
  syslog change <switch> [user] [from] [port]
                          a login, then three commands on a port and the CONFIG_I that closes the session; the
                          switch's config changes too, so the archive stores a new version ~90 s later
  syslog port <switch> <port> down|up       a port's LINK and LINEPROTO lines
  syslog gap <switch>     two messages with three numbers skipped between them (a lost-messages warning)
  syslog replay <switch>  the session captured from s_111 (field-data/syslog/), sent as that switch

  config <switch> <command>...
                          change the switch's config without a word in syslog (as when the messages are lost):
                          the nightly fetch or "Fetch now" on /configs finds it as an unlogged change
                          e.g. pnpm sim config s_413 'interface Gi0/9' 'shutdown'
  save <switch>           write memory: the running-config becomes the startup-config (a change stays unsaved
                          until then, which the nightly fetch reports)
  ssh rekey <switch>      give the switch a new SSH host key, as a replaced switch would have; the archive
                          refuses it until an admin trusts it on /configs. Restart \`pnpm collector:sim\` after.
  ssh rekey <switch> off  back to the shared key
  ssh account <name>      give the switch the monitor's own account (SWITCH_SSH_USER), as if typed by hand: a switch
                          added with "Add" under this name then lets the monitor sign in. The switch needn't exist yet
  ssh account <name> off  take it away again

Every simulated switch takes admin / admin over SSH (an admin's own account) and has a shell with configuration mode.

Switching a device off or on also sends its neighbours' port-down or port-up lines, as real switches log them.
Syslog goes to SYSLOG_PORT on this machine; the collector must run as \`pnpm collector:sim\`. The configs live in
.sim/configs/ (delete a file to start that switch over); the app reads them over SSH when it runs as \`pnpm dev:sim\`.

A device is its name, a unique start of its name (s_413), or its address.`;

/*------ The Monitor's Account ------*/
/** Writes (or removes) the archive's account in the switch's extras, which the simulated SSH server checks first. */
async function giveMonitorAccount({ name, off }: { name: string; off: boolean }): Promise<void> {
  if (!env.SWITCH_SSH_USER || !env.SWITCH_SSH_PASSWORD) {
    console.error("SWITCH_SSH_USER and SWITCH_SSH_PASSWORD aren't set: the monitor has no account to give.");
    process.exit(1);
  }
  const extras = await readSimExtras(name);
  if (off) delete extras.accounts[env.SWITCH_SSH_USER];
  else extras.accounts[env.SWITCH_SSH_USER] = env.SWITCH_SSH_PASSWORD;
  await writeSimExtras({ name, extras });
  console.info(
    off
      ? `${name} no longer has the monitor's account ${env.SWITCH_SSH_USER}.`
      : `${name} has the monitor's account ${env.SWITCH_SSH_USER} now.`,
  );
}

/*------ Devices by Name ------*/
type Row = { name: string; address: string };

/** Finds each argument's device by name, unique name prefix or address; exits on one that matches none or several. */
function resolve(rows: Row[], args: string[]): string[] {
  return args.map((arg) => {
    const exact = rows.find((row) => row.name === arg || row.address === arg);
    if (exact) return exact.name;
    const matches = rows.filter((row) => row.name.startsWith(arg));
    if (matches.length === 1) return matches[0].name;
    console.error(
      matches.length === 0 ? `No device "${arg}".` : `"${arg}" matches ${matches.map((row) => row.name).join(", ")}.`,
    );
    process.exit(1);
  });
}

/*------ Commands ------*/
async function status(state: SimState): Promise<void> {
  const rows = await db
    .select({ name: device.name, address: device.mgmtIp, state: deviceStatus.state, since: deviceStatus.since })
    .from(device)
    .leftJoin(deviceStatus, eq(deviceStatus.deviceId, device.id))
    .orderBy(asc(device.name));
  const outages = await readSimOutages();
  const off = new Set(state.off);
  const snmpOff = new Set(state.snmpOff);
  const width = Math.max(0, ...rows.map((row) => row.name.length));
  for (const row of rows) {
    const switched = off.has(row.name)
      ? "OFF"
      : snmpOff.has(row.name)
        ? "on, SNMP off"
        : outages[row.name]
          ? `chaos off until ${outages[row.name].slice(11, 19)}`
          : "on";
    const since = row.since ? ` since ${row.since.toISOString().slice(11, 19)}` : "";
    console.info(
      `${row.name.padEnd(width)}  ${row.address.padEnd(15)}  ${switched.padEnd(26)}  ${row.state ?? "unknown"}${since}`,
    );
  }
  const now = Date.now();
  for (const burst of state.bursts.filter((entry) => Date.parse(entry.until) > now)) {
    console.info(`\nburst: ${burst.mbps} Mbps to ${burst.device} until ${burst.until.slice(11, 19)}`);
  }
  console.info(`\nloss ${state.lossPercent}% · chaos ${state.chaos ? "on" : "off"} · times in UTC`);
}

/*------ Syslog ------*/
/** The address of the device a CLI argument names. */
function addressOf(arg: string | undefined): string {
  return deviceOf(arg).address;
}

/** The device a CLI argument names; exits with the usage when there is none. */
function deviceOf(arg: string | undefined): Row {
  if (!arg) {
    console.info(USAGE);
    process.exit(1);
  }
  const [name] = resolve(rows, [arg]);
  return rows.find((row) => row.name === name)!;
}

async function syslog([scenario, target, ...rest]: string[]): Promise<void> {
  const address = addressOf(target);
  const user = rest[0] || "admin";
  const from = rest[1] || "192.168.1.10";
  let sent: number;
  switch (scenario) {
    case "login":
      sent = await sendSimSyslog({ address, lines: loginLines({ user, from }) });
      break;
    case "fail":
      sent = await sendSimSyslog({
        address,
        lines: failedLines({ user, from, attempts: Math.max(1, Number(rest[2]) || 1) }),
      });
      break;
    case "change": {
      const commands = changeCommands(rest[2] || "Gi0/5");
      await changeSimConfig({ ...deviceOf(target), commands });
      sent = await sendSimSyslog({ address, lines: changeLines({ user, from, commands }) });
      break;
    }
    case "port": {
      const [port, portState] = rest;
      if (!port || (portState !== "down" && portState !== "up")) {
        console.info(USAGE);
        process.exit(1);
      }
      sent = await sendSimSyslog({ address, lines: portLines({ port, state: portState }) });
      break;
    }
    case "gap":
      sent = await sendSimSyslog({ address, lines: portLines({ port: "Gi0/9", state: "up" }), skip: 3 });
      break;
    case "replay":
      sent = await sendSimSyslog({ address, raw: capturedLines() });
      break;
    default:
      console.info(USAGE);
      process.exit(1);
  }
  console.info(`Sent ${sent} syslog lines as ${address}.`);
}

/** The switches at the other end of each device's links log their port going down or up, if they are on. */
async function neighboursLog({ names, state, off }: { names: string[]; state: "up" | "down"; off: Set<string> }) {
  const all = await db
    .select({ id: device.id, name: device.name, address: device.mgmtIp, kind: device.kind })
    .from(device);
  const byName = new Map(all.map((row) => [row.name, row]));
  const byId = new Map(all.map((row) => [row.id, row]));
  const links = await db.select().from(link);
  for (const name of names) {
    const switched = byName.get(name);
    if (!switched) continue;
    for (const row of links) {
      const [otherId, otherPort] =
        row.aDeviceId === switched.id
          ? [row.bDeviceId, row.bPort]
          : row.bDeviceId === switched.id
            ? [row.aDeviceId, row.aPort]
            : [null, null];
      const other = otherId === null ? undefined : byId.get(otherId);
      if (!other || !otherPort || off.has(other.name) || other.kind === "ap") continue;
      await sendSimSyslog({ address: other.address, lines: portLines({ port: otherPort, state }) });
    }
  }
}

const state = await readSimState();
const [command, ...args] = process.argv.slice(2);
const rows = await db.select({ name: device.name, address: device.mgmtIp }).from(device);

switch (command) {
  case undefined:
    break;
  case "off": {
    const names = resolve(rows, args);
    state.off = [...new Set([...state.off, ...names])];
    await neighboursLog({ names, state: "down", off: new Set(state.off) });
    break;
  }
  case "on": {
    const names = new Set(args.length === 1 && args[0] === "all" ? state.off : resolve(rows, args));
    state.off = state.off.filter((name) => !names.has(name));
    await neighboursLog({ names: [...names], state: "up", off: new Set(state.off) });
    break;
  }
  case "config": {
    const [target, ...commands] = args;
    if (commands.length === 0) {
      console.info(USAGE);
      process.exit(1);
    }
    await changeSimConfig({ ...deviceOf(target), commands });
    console.info(`Changed the config of ${deviceOf(target).name}; nothing was logged.`);
    await db.$client.end();
    process.exit(0);
    break;
  }
  case "save": {
    const [target] = args;
    if (!target) {
      console.info(USAGE);
      process.exit(1);
    }
    await saveSimConfig(deviceOf(target));
    console.info(`Saved the running-config of ${deviceOf(target).name} as its startup-config.`);
    await db.$client.end();
    process.exit(0);
    break;
  }
  case "ssh": {
    const [action, target, off] = args;
    if ((action !== "rekey" && action !== "account") || !target) {
      console.info(USAGE);
      process.exit(1);
    }
    if (action === "account") {
      await giveMonitorAccount({ name: target, off: off === "off" });
      await db.$client.end();
      process.exit(0);
    }
    const { name } = deviceOf(target);
    if (off === "off") await rm(switchHostKeyFile(name), { force: true });
    else await writeHostKey(switchHostKeyFile(name));
    console.info(
      `${name} ${off === "off" ? "uses the shared SSH key again" : "has a new SSH key"}; restart \`pnpm collector:sim\`.`,
    );
    await db.$client.end();
    process.exit(0);
    break;
  }
  case "syslog":
    await syslog(args);
    await db.$client.end();
    process.exit(0);
    break;
  case "loss":
    state.lossPercent = Math.min(100, Math.max(0, Number(args[0]) || 0));
    break;
  case "chaos":
    state.chaos = args[0] === "on";
    break;
  case "burst": {
    if (args[0] === "off") {
      state.bursts = [];
      break;
    }
    const [name] = resolve(rows, args.slice(0, 1));
    const mbps = Number(args[1] ?? 600);
    const minutes = Number(args[2] ?? 5);
    if (!(mbps > 0) || !(minutes > 0)) {
      console.error("Mbps and minutes are positive numbers.");
      process.exit(1);
    }
    const now = Date.now();
    // Ended ones are dropped here, so the list doesn't grow.
    state.bursts = [
      ...state.bursts.filter((burst) => Date.parse(burst.until) > now),
      { device: name, mbps, from: new Date(now).toISOString(), until: new Date(now + minutes * 60_000).toISOString() },
    ];
    break;
  }
  case "snmp": {
    const [mode, ...names] = args;
    if (mode === "off") state.snmpOff = [...new Set([...state.snmpOff, ...resolve(rows, names)])];
    else if (mode === "on") {
      const on = new Set(names.length === 1 && names[0] === "all" ? state.snmpOff : resolve(rows, names));
      state.snmpOff = state.snmpOff.filter((name) => !on.has(name));
    } else {
      console.info(USAGE);
      process.exit(1);
    }
    break;
  }
  case "plug": {
    if (args[0] === "off") {
      state.plugs = [];
      break;
    }
    const [target, port, kind] = args;
    if (!target || !port || !["hub", "vms", "phone", "off"].includes(kind ?? "")) {
      console.info(USAGE);
      process.exit(1);
    }
    const { name } = deviceOf(target);
    const short = shortPortName(port);
    state.plugs = state.plugs.filter((plug) => plug.device !== name || plug.port !== short);
    if (kind !== "off") state.plugs.push({ device: name, port: short, kind: kind as "hub" | "vms" | "phone" });
    console.info(
      kind === "off" ? `Nothing extra behind ${name} ${short} now.` : `A ${kind} is behind ${name} ${short} now.`,
    );
    break;
  }
  case "reset":
    Object.assign(state, { off: [], lossPercent: 0, chaos: false, bursts: [], snmpOff: [], plugs: [] });
    break;
  default:
    console.info(USAGE);
    process.exit(command === "help" || command === "--help" ? 0 : 1);
}

if (command !== undefined) await writeSimState(state);
await status(state);
await db.$client.end();
