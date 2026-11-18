import snmp from "net-snmp";
import type { Logger } from "pino";

import { OID } from "#/collector/snmp-oids";
import type { SnmpCredentials, SnmpTarget } from "#/collector/snmp-session.server";
import type { Database } from "#/db/client.server";
import { device, link } from "#/db/schema";
import { reachableDevices } from "#/sim/network";
import { buildSimNetwork, flowBytes, longPortName, uploadShare } from "#/sim/snmp-model";
import type { Flow, ModelBurst, SimPort, SimSwitch } from "#/sim/snmp-model";
import { readSimOutages, readSimState } from "#/sim/state.server";

/*===== Simulated SNMP Agents =====*/
// The simulated network's switches answer SNMP (PLAN.md 6): one real net-snmp agent per switch on 127.0.0.1, port
// `SIM_SNMP_BASE_PORT + device id`, with the collector's SNMPv3 user, so the poller runs exactly as against the real
// ones. What they report comes from `src/sim/snmp-model.ts`. A switch `pnpm sim` turns off (or that chaos takes, or that
// sits behind one that is off) closes its agent and stops answering; turned on again, it boots afresh: uptime and
// counters start from zero, as after a real reload. When the collector starts, the switches that are on have been up
// for weeks (`upFor`), as a real network's have: booting them all with the dev server would give every switch an
// uptime of minutes.
//
// The ports and neighbours are worked out from the database when the collector starts: restart it after
// `pnpm db:seed:sim`.

export const SIM_SNMP_BASE_PORT = 16_100;

/** How often the agents check `pnpm sim`'s settings. */
const REFRESH_MS = 3000;

/** Where a simulated switch's agent listens. */
export function simSnmpTarget(entry: { id: number }): SnmpTarget {
  return { host: "127.0.0.1", port: SIM_SNMP_BASE_PORT + entry.id };
}

// net-snmp's types leave the agent untyped: the little of it used here.
type Agent = { close: () => void };
type MibRequest = { oid: string; instanceNode: { value: unknown }; done: () => void };

const RO = snmp.MaxAccess["read-only"];
const NA = snmp.MaxAccess["not-accessible"];

/*===== One Switch =====*/
type PortCounters = { outBytes: number; inBytes: number; inErrors: number; outErrors: number };

type Running = {
  agent: Agent;
  sw: SimSwitch;
  bootMs: number;
  /** Counters as of `segmentStart`; from then on, the flows of the devices that were on at that moment add to them. */
  base: Map<number, PortCounters>;
  segmentStart: number;
};

const DAY_MS = 86_400_000;

/**
 * How long a switch that is on when the collector starts has been up: 4 to 88 days and part of one, fixed by its ID,
 * so each switch reads differently and the same one reads the same after every restart. The poller only compares
 * uptimes within one run (a smaller one is a reboot), so starting from a time in the past reports none.
 */
function upFor(deviceId: number): number {
  return (((deviceId * 7919) % 85) + 4) * DAY_MS + ((deviceId * 37_123_457) % DAY_MS);
}

/**
 * The SNMP view of the network at this moment, which the agents' handlers read. `errors`: input errors per minute that
 * `pnpm sim errors` put on ports, by `<device>:<port>`.
 */
type World = { on: Set<string>; onIds: Set<number>; bursts: ModelBurst[]; errors: Map<string, number> };

function counter64(value: number): Buffer {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(Math.max(0, Math.floor(value))));
  return buffer;
}

/** Bytes a port moved out and in between two moments, from the flows of the devices that are on. */
function portBytes({ port, fromMs, toMs, world }: { port: SimPort; fromMs: number; toMs: number; world: World }) {
  let outBytes = 0;
  let inBytes = 0;
  if (!port.traffic) return { outBytes, inBytes };
  const bytes = (flow: Flow) =>
    world.on.has(flow.device) ? flowBytes({ flow, fromMs, toMs, bursts: world.bursts }) : 0;
  for (const flow of port.traffic.down) {
    const download = bytes(flow);
    outBytes += download;
    inBytes += download * uploadShare(flow);
  }
  for (const flow of port.traffic.up) {
    const download = bytes(flow);
    inBytes += download;
    outBytes += download * uploadShare(flow);
  }
  return { outBytes: outBytes * port.traffic.share, inBytes: inBytes * port.traffic.share };
}

/** Errors per second a port makes now: none while it is down, else what `pnpm sim errors` set or its own. */
function errorRates({ running, port, world }: { running: Running; port: SimPort; world: World }) {
  if (operStatus(port, world) !== 1) return { inRate: 0, outRate: 0 };
  const set = world.errors.get(`${running.sw.device.name}:${port.name}`);
  return set === undefined ? { inRate: port.errorRate, outRate: port.outErrorRate } : { inRate: set / 60, outRate: 0 };
}

/**
 * A port's counters now: what it had at the segment's start, plus what moved since. Management VLAN: a trickle. A
 * port's errors before the first segment are its own rate over the uptime, so a switch up for weeks has a count.
 */
function countersNow({
  running,
  port,
  world,
  now,
}: {
  running: Running;
  port: SimPort;
  world: World;
  now: number;
}): PortCounters {
  const sinceBoot = (running.segmentStart - running.bootMs) / 1000;
  const base = running.base.get(port.ifIndex) ?? {
    outBytes: 0,
    inBytes: 0,
    inErrors: port.errorRate * sinceBoot,
    outErrors: port.outErrorRate * sinceBoot,
  };
  if (port.name === "Vl1") {
    const seconds = (now - running.bootMs) / 1000;
    return { outBytes: seconds * 600, inBytes: seconds * 450, inErrors: 0, outErrors: 0 };
  }
  const moved = portBytes({ port, fromMs: running.segmentStart, toMs: now, world });
  const { inRate, outRate } = errorRates({ running, port, world });
  const seconds = Math.max(0, now - running.segmentStart) / 1000;
  return {
    outBytes: base.outBytes + moved.outBytes,
    inBytes: base.inBytes + moved.inBytes,
    inErrors: base.inErrors + inRate * seconds,
    outErrors: base.outErrors + outRate * seconds,
  };
}

function operStatus(port: SimPort, world: World): number {
  if (port.name === "Vl1") return 1;
  if (port.peerDeviceId !== null) return world.onIds.has(port.peerDeviceId) ? 1 : 2;
  return port.traffic ? 1 : 2;
}

/** Starts one switch's agent, serving the system group, the port tables, the chassis model and CDP. */
function startAgent({
  sw,
  credentials,
  world,
  bootMs,
  log,
}: {
  sw: SimSwitch;
  credentials: SnmpCredentials;
  world: () => World;
  /** When the switch booted: now, or weeks ago for one that was already on when the collector started. */
  bootMs: number;
  log: Logger;
}): Running {
  const agent = snmp.createAgent({ port: simSnmpTarget(sw.device).port, address: "127.0.0.1" }, (error: unknown) => {
    if (error) log.debug({ device: sw.device.name, err: error }, "simulated agent error");
  });
  agent.getAuthorizer().addUser({
    name: credentials.user,
    level: snmp.SecurityLevel.authPriv,
    authProtocol: snmp.AuthProtocols.sha,
    authKey: credentials.authKey,
    privProtocol: snmp.PrivProtocols.aes,
    privKey: credentials.privKey,
  });

  const running: Running = { agent, sw, bootMs, base: new Map(), segmentStart: Date.now() };
  const portsByIndex = new Map(sw.ports.map((port) => [port.ifIndex, port]));
  const mib = agent.getMib();

  /** The column and row of a table cell's OID, under `entry`. */
  const cell = (request: MibRequest, entry: string) => {
    const [column, index] = request.oid
      .slice(entry.length + 1)
      .split(".")
      .map(Number);
    return { column, port: portsByIndex.get(index) };
  };

  /*------ System ------*/
  const scalar = (name: string, oid: string, type: number, value: unknown, handler?: (request: MibRequest) => void) => {
    mib.registerProvider({ name, type: snmp.MibProviderType.Scalar, oid, scalarType: type, maxAccess: RO, handler });
    mib.setScalarValue(name, value);
  };
  scalar("sysDescr", OID.sysDescr.slice(0, -2), snmp.ObjectType.OctetString, sw.sysDescr);
  scalar("sysUpTime", OID.sysUpTime.slice(0, -2), snmp.ObjectType.TimeTicks, 0, (request) => {
    request.instanceNode.value = Math.floor((Date.now() - running.bootMs) / 10) % 2 ** 32;
    request.done();
  });
  scalar("sysName", OID.sysName.slice(0, -2), snmp.ObjectType.OctetString, sw.device.name);

  /*------ ifTable ------*/
  mib.registerProvider({
    name: "ifTable",
    type: snmp.MibProviderType.Table,
    oid: OID.ifEntry,
    maxAccess: NA,
    tableColumns: [
      { number: 1, name: "ifIndex", type: snmp.ObjectType.Integer, maxAccess: RO },
      { number: 2, name: "ifDescr", type: snmp.ObjectType.OctetString, maxAccess: RO },
      { number: 8, name: "ifOperStatus", type: snmp.ObjectType.Integer, maxAccess: RO },
      { number: 14, name: "ifInErrors", type: snmp.ObjectType.Counter, maxAccess: RO },
      { number: 20, name: "ifOutErrors", type: snmp.ObjectType.Counter, maxAccess: RO },
    ],
    tableIndex: [{ columnName: "ifIndex" }],
    handler: (request: MibRequest) => {
      const { column, port } = cell(request, OID.ifEntry);
      if (port && column === 8) request.instanceNode.value = operStatus(port, world());
      if (port && (column === 14 || column === 20)) {
        const counters = countersNow({ running, port, world: world(), now: Date.now() });
        // Counter32: wraps at 2³², as a real switch's does.
        request.instanceNode.value = Math.floor(column === 14 ? counters.inErrors : counters.outErrors) % 2 ** 32;
      }
      request.done();
    },
  });

  /*------ ifXTable ------*/
  mib.registerProvider({
    name: "ifXTable",
    type: snmp.MibProviderType.Table,
    oid: OID.ifXEntry,
    maxAccess: NA,
    tableColumns: [
      { number: 1, name: "ifName", type: snmp.ObjectType.OctetString, maxAccess: RO },
      { number: 6, name: "ifHCInOctets", type: snmp.ObjectType.Counter64, maxAccess: RO },
      { number: 10, name: "ifHCOutOctets", type: snmp.ObjectType.Counter64, maxAccess: RO },
      { number: 15, name: "ifHighSpeed", type: snmp.ObjectType.Gauge, maxAccess: RO },
      { number: 18, name: "ifAlias", type: snmp.ObjectType.OctetString, maxAccess: RO },
    ],
    tableAugments: "ifTable",
    handler: (request: MibRequest) => {
      const { column, port } = cell(request, OID.ifXEntry);
      if (port && (column === 6 || column === 10)) {
        const counters = countersNow({ running, port, world: world(), now: Date.now() });
        request.instanceNode.value = counter64(column === 6 ? counters.inBytes : counters.outBytes);
      }
      request.done();
    },
  });

  for (const port of sw.ports) {
    mib.addTableRow("ifTable", [port.ifIndex, longPortName(port.name), 2, 0, 0]);
    mib.addTableRow("ifXTable", [port.ifIndex, port.name, counter64(0), counter64(0), port.speedMbps, port.alias]);
  }

  /*------ ENTITY-MIB: the Chassis ------*/
  mib.registerProvider({
    name: "entPhysicalTable",
    type: snmp.MibProviderType.Table,
    oid: OID.entPhysicalModelName.split(".").slice(0, -2).join("."),
    maxAccess: NA,
    tableColumns: [
      { number: 1, name: "entPhysicalIndex", type: snmp.ObjectType.Integer, maxAccess: NA },
      { number: 13, name: "entPhysicalModelName", type: snmp.ObjectType.OctetString, maxAccess: RO },
    ],
    tableIndex: [{ columnName: "entPhysicalIndex" }],
  });
  mib.addTableRow("entPhysicalTable", [1, sw.device.model ?? ""]);

  /*------ Port-Channel Membership ------*/
  // LACP's table, as the real 2960s and 4500 serve it: a row per physical port, 0 for one in no channel.
  mib.registerProvider({
    name: "dot3adAggPortTable",
    type: snmp.MibProviderType.Table,
    oid: OID.dot3adAggPortAttachedAggID.split(".").slice(0, -1).join("."),
    maxAccess: NA,
    tableColumns: [
      { number: 1, name: "dot3adAggPortIndex", type: snmp.ObjectType.Integer, maxAccess: NA },
      { number: 13, name: "dot3adAggPortAttachedAggID", type: snmp.ObjectType.Integer, maxAccess: RO },
    ],
    tableIndex: [{ columnName: "dot3adAggPortIndex" }],
  });
  for (const port of sw.ports) {
    if (!port.name.startsWith("Po")) mib.addTableRow("dot3adAggPortTable", [port.ifIndex, port.channelIfIndex ?? 0]);
  }

  /*------ CDP ------*/
  mib.registerProvider({
    name: "cdpCacheTable",
    type: snmp.MibProviderType.Table,
    oid: OID.cdpCacheEntry,
    maxAccess: NA,
    tableColumns: [
      { number: 1, name: "cdpCacheIfIndex", type: snmp.ObjectType.Integer, maxAccess: NA },
      { number: 2, name: "cdpCacheDeviceIndex", type: snmp.ObjectType.Integer, maxAccess: NA },
      { number: 4, name: "cdpCacheAddress", type: snmp.ObjectType.OctetString, maxAccess: RO },
      { number: 6, name: "cdpCacheDeviceId", type: snmp.ObjectType.OctetString, maxAccess: RO },
      { number: 7, name: "cdpCacheDevicePort", type: snmp.ObjectType.OctetString, maxAccess: RO },
      { number: 8, name: "cdpCachePlatform", type: snmp.ObjectType.OctetString, maxAccess: RO },
    ],
    tableIndex: [{ columnName: "cdpCacheIfIndex" }, { columnName: "cdpCacheDeviceIndex" }],
  });
  const byName = new Map(sw.ports.map((port) => [port.name, port]));
  const perPort = new Map<number, number>();
  for (const neighbor of sw.cdp) {
    const port = byName.get(neighbor.localPort);
    if (!port) continue;
    const deviceIndex = (perPort.get(port.ifIndex) ?? 0) + 1;
    perPort.set(port.ifIndex, deviceIndex);
    const address = Buffer.from(neighbor.address.split(".").map(Number));
    mib.addTableRow("cdpCacheTable", [
      port.ifIndex,
      deviceIndex,
      address,
      neighbor.deviceId,
      neighbor.port,
      neighbor.platform,
    ]);
  }

  return running;
}

/*===== All Switches =====*/
/**
 * Starts the simulated switches' agents and keeps them in step with `pnpm sim` until `stop()`. Every switch in the
 * database with SNMP enabled gets one.
 */
export async function startSimulatedSnmp({
  db,
  credentials,
  log,
}: {
  db: Database;
  credentials: SnmpCredentials;
  log: Logger;
}): Promise<{ stop: () => void }> {
  /*------ The Network ------*/
  const devices = await db
    .select({
      id: device.id,
      name: device.name,
      kind: device.kind,
      icon: device.icon,
      address: device.mgmtIp,
      model: device.model,
      parentId: device.parentDeviceId,
      snmpEnabled: device.snmpEnabled,
    })
    .from(device);
  const links = await db
    .select({
      aDeviceId: link.aDeviceId,
      aPort: link.aPort,
      bDeviceId: link.bDeviceId,
      bPort: link.bPort,
      bLabel: link.bLabel,
      members: link.members,
    })
    .from(link);
  const enabled = new Set(devices.filter((entry) => entry.snmpEnabled).map((entry) => entry.id));
  const switches = buildSimNetwork({ devices, links }).filter((sw) => enabled.has(sw.device.id));

  /*------ The World Now ------*/
  let world: World = { on: new Set(), onIds: new Set(), bursts: [], errors: new Map() };
  const running = new Map<number, Running>();
  /** Switches that have had an agent in this run: one started again was off, and boots afresh. */
  const started = new Set<number>();

  async function refresh(): Promise<void> {
    const [state, outages] = await Promise.all([readSimState(), readSimOutages()]);
    const now = Date.now();
    const off = new Set([
      ...state.off,
      ...Object.entries(outages)
        .filter(([, until]) => Date.parse(until) > now)
        .map(([name]) => name),
    ]);
    const reachable = reachableDevices({ devices, off });
    const next: World = {
      onIds: new Set(reachable.keys()),
      on: new Set(devices.filter((entry) => reachable.has(entry.id)).map((entry) => entry.name)),
      bursts: state.bursts.map((burst) => ({
        device: burst.device,
        mbps: burst.mbps,
        from: Date.parse(burst.from),
        until: Date.parse(burst.until),
      })),
      errors: new Map(state.errors.map((entry) => [`${entry.device}:${entry.port}`, entry.perMinute])),
    };

    // Which devices are on (or the bursts, or the errors) changed: fold every port's counters up to now, so the users
    // that stop (or start) count only from here on. Counters never go back.
    const changed =
      next.on.size !== world.on.size ||
      [...next.on].some((name) => !world.on.has(name)) ||
      JSON.stringify(next.bursts) !== JSON.stringify(world.bursts) ||
      JSON.stringify([...next.errors]) !== JSON.stringify([...world.errors]);
    if (changed) {
      for (const entry of running.values()) {
        for (const port of entry.sw.ports) {
          entry.base.set(port.ifIndex, countersNow({ running: entry, port, world, now }));
        }
        entry.segmentStart = now;
      }
    }
    world = next;

    /*------ Agents On and Off ------*/
    for (const sw of switches) {
      const on = world.onIds.has(sw.device.id) && !state.snmpOff.includes(sw.device.name);
      const agent = running.get(sw.device.id);
      if (on && !agent) {
        // Up since before the collector started, the first time; a switch turned on during the run boots now.
        const bootMs = started.has(sw.device.id) ? now : now - upFor(sw.device.id);
        started.add(sw.device.id);
        running.set(sw.device.id, startAgent({ sw, credentials, world: () => world, bootMs, log }));
      } else if (!on && agent) {
        agent.agent.close();
        running.delete(sw.device.id);
      }
    }
  }

  await refresh();
  log.info({ switches: switches.length, firstPort: SIM_SNMP_BASE_PORT }, "simulated snmp agents started");
  const timer = setInterval(() => {
    refresh().catch((error: unknown) => log.error({ err: error }, "simulated snmp refresh failed"));
  }, REFRESH_MS);

  return {
    stop: () => {
      clearInterval(timer);
      for (const entry of running.values()) entry.agent.close();
      running.clear();
    },
  };
}
