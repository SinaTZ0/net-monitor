import { asc, eq } from "drizzle-orm";

import { db } from "#/db/client.server";
import { device, deviceStatus } from "#/db/schema";
import { readSimOutages, readSimState, writeSimState } from "#/sim/state.server";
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
  reset                   everything on, no loss, no chaos, no bursts

A device is its name, a unique start of its name (s_413), or its address.`;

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

const state = await readSimState();
const [command, ...args] = process.argv.slice(2);
const rows = await db.select({ name: device.name, address: device.mgmtIp }).from(device);

switch (command) {
  case undefined:
    break;
  case "off":
    state.off = [...new Set([...state.off, ...resolve(rows, args)])];
    break;
  case "on": {
    const names = new Set(args.length === 1 && args[0] === "all" ? state.off : resolve(rows, args));
    state.off = state.off.filter((name) => !names.has(name));
    break;
  }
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
  case "reset":
    Object.assign(state, { off: [], lossPercent: 0, chaos: false, bursts: [], snmpOff: [] });
    break;
  default:
    console.info(USAGE);
    process.exit(command === "help" || command === "--help" ? 0 : 1);
}

if (command !== undefined) await writeSimState(state);
await status(state);
await db.$client.end();
