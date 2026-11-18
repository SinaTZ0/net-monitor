import { rm } from "node:fs/promises";

import { and, asc, eq } from "drizzle-orm";

import { db } from "#/db/client.server";
import { shortPortName } from "#/lib/port-names";
import { env } from "#/env.server";
import { device, deviceStatus, link, networkInterface } from "#/db/schema";
import { ageSimNetwork } from "#/sim/port-history.server";
import { readSimOutages, readSimState, writeSimState } from "#/sim/state.server";
import { changeSimConfig, readSimExtras, saveSimConfig, writeSimExtras } from "#/sim/config.server";
import { switchHostKeyFile, writeHostKey } from "#/sim/ssh.server";
import {
  capturedLines,
  changeCommands,
  changeLines,
  dupAddrLines,
  failedLines,
  flapLines,
  loginLines,
  loopLines,
  portLines,
  sendSimSyslog,
  simMac,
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
  errors <switch> <port> [per-minute]
                          input errors on a port that is up (a bad cable), 20 a minute by default, for the
                          error-port list; they show after its next poll (5 minutes, 30 s on a map link)
  errors <switch> <port> off | errors off
                          stop one, or all of them (the ports that err by themselves keep on)
  history [days]          as if the monitor had watched the switches for <days> days (45): their added time moves
                          back, and some ports that are down get a last-up time from weeks ago (the unused-port list)
  dupip <ip> [on|off]     two machines share the IP: the core's ARP table (show ip arp, read every 5 min or on
                          demand) gives it one MAC, then another, alternating read by read; for the IP-conflicts tool
  dupip off               no IP shared
  reset                   everything on, no loss, no chaos, no bursts, nothing plugged, no errors

  syslog login <switch> [user] [from]       a successful SSH login (admin from 192.168.1.10 by default)
  syslog fail <switch> [user] [from] [n]    n failed attempts (1), two log lines each, as SSH clients make
  syslog change <switch> [user] [from] [port]
                          a login, then three commands on a port and the CONFIG_I that closes the session; the
                          switch's config changes too, so the archive stores a new version ~90 s later
  syslog port <switch> <port> down|up       a port's LINK and LINEPROTO lines
  syslog gap <switch>     two messages with three numbers skipped between them (a lost-messages warning)
  syslog replay <switch>  the session captured from s_111 (field-data/syslog/), sent as that switch
  syslog flap <switch> [port-a] [port-b] [n]
                          one MAC flapping between two ports (Gi0/5 and Gi0/7), n lines (6) 1.5 s apart: a laptop
                          between its dock and Wi-Fi; one event on /tools/loops, a machine moving
  syslog loop <switch> [port-a] [port-b]
                          a loop: 12 MACs in 3 VLANs flapping between the switch's uplink (else Gi0/24) and Gi0/9,
                          three rounds; one event, a likely loop on /tools/loops
  syslog dupaddr <switch> [mac]
                          another machine (0011.2233.4455) answers for the switch's own address: three DUPADDR lines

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
    case "flap": {
      const [a = "Gi0/5", b = "Gi0/7", n] = rest;
      const count = Math.max(1, Number(n) || 6);
      const lines = flapLines({ mac: simMac(0xa1), vlan: 10, a: shortPortName(a), b: shortPortName(b), count });
      sent = await sendSimSyslog({ address, lines, spacingMs: 1500 });
      break;
    }
    case "loop": {
      const a = shortPortName(rest[0] || (await uplinkOf(address)) || "Gi0/24");
      const b = shortPortName(rest[1] || "Gi0/9");
      sent = await sendSimSyslog({ address, lines: loopLines({ a, b, macs: 12, rounds: 3 }), spacingMs: 50 });
      break;
    }
    case "dupaddr": {
      const mac = rest[0] || "0011.2233.4455";
      sent = await sendSimSyslog({ address, lines: dupAddrLines({ ip: address, mac, count: 3 }), spacingMs: 1000 });
      break;
    }
    default:
      console.info(USAGE);
      process.exit(1);
  }
  console.info(`Sent ${sent} syslog lines as ${address}.`);
}

/** The switch's port on its first link on the map (its uplink, usually), or null without one. */
async function uplinkOf(address: string): Promise<string | null> {
  const [row] = await db.select({ id: device.id }).from(device).where(eq(device.mgmtIp, address));
  if (!row) return null;
  const links = await db.select().from(link);
  const found = links.find((entry) => entry.aDeviceId === row.id || entry.bDeviceId === row.id);
  if (!found) return null;
  return found.aDeviceId === row.id ? found.aPort : found.bPort;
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
      // Only a switch logs its port going down; an other device on the far end logs nothing.
      if (!other || !otherPort || off.has(other.name) || other.kind === "other") continue;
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
  case "errors": {
    if (args[0] === "off") {
      state.errors = [];
      break;
    }
    const [target, port, rate] = args;
    const perMinute = rate === undefined ? 20 : Number(rate);
    if (!target || !port || (rate !== "off" && !(perMinute > 0))) {
      console.info(USAGE);
      process.exit(1);
    }
    const { name } = deviceOf(target);
    const short = shortPortName(port);
    state.errors = state.errors.filter((entry) => entry.device !== name || entry.port !== short);
    if (rate !== "off") state.errors.push({ device: name, port: short, perMinute });
    console.info(
      rate === "off" ? `No extra errors on ${name} ${short}.` : `${name} ${short} makes ${perMinute} errors a minute.`,
    );
    // A port with nothing plugged in counts no errors: say so, rather than leave the list empty without a word.
    const [polled] = await db
      .select({ operStatus: networkInterface.operStatus })
      .from(networkInterface)
      .innerJoin(device, eq(device.id, networkInterface.deviceId))
      .where(and(eq(device.name, name), eq(networkInterface.ifName, short)));
    if (rate !== "off" && polled?.operStatus !== "up") {
      console.warn(
        `${name} ${short} isn't up (${polled?.operStatus ?? "never polled"}): it counts no errors until it is.`,
      );
    }
    break;
  }
  case "history": {
    // Rewrites history in the database: never against a production one.
    if (env.NODE_ENV === "production") {
      console.error("pnpm sim history is for development only.");
      process.exit(1);
    }
    const days = Number(args[0] ?? 45);
    if (!(days >= 1)) {
      console.info(USAGE);
      process.exit(1);
    }
    const aged = await ageSimNetwork({ db, days });
    console.info(
      `${aged.switches} switches watched for ${days} days now; ${aged.ports} ports got a last-up time in the past.`,
    );
    await db.$client.end();
    process.exit(0);
    break;
  }
  case "dupip": {
    // Two machines with one IP: the core's ARP table gives the IP one MAC, then the other, read after read.
    if (args[0] === "off") {
      state.duplicateIps = [];
      console.info("No IP is shared now.");
      break;
    }
    const [ip, mode = "on"] = args;
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip ?? "") || !["on", "off"].includes(mode)) {
      console.info(USAGE);
      process.exit(1);
    }
    state.duplicateIps = state.duplicateIps.filter((entry) => entry !== ip);
    if (mode === "on") state.duplicateIps.push(ip);
    console.info(
      mode === "on"
        ? `Two machines share ${ip} now: the core that serves it shows its MAC flipping on each \`show ip arp\`.`
        : `${ip} has one machine again.`,
    );
    break;
  }
  case "reset":
    state.duplicateIps = [];
    Object.assign(state, { off: [], lossPercent: 0, chaos: false, bursts: [], snmpOff: [], plugs: [], errors: [] });
    break;
  default:
    console.info(USAGE);
    process.exit(command === "help" || command === "--help" ? 0 : 1);
}

if (command !== undefined) await writeSimState(state);
await status(state);
await db.$client.end();
