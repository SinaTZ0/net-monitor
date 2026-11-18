import { and, eq, inArray, sql } from "drizzle-orm";
import type { Logger } from "pino";

import { OID, OPER_STATUS } from "#/collector/snmp-oids";
import { asBigInt, asIpv4, asNumber, asText, openSnmpSession } from "#/collector/snmp-session.server";
import type { SnmpCredentials, SnmpSession, SnmpTarget, SnmpValue } from "#/collector/snmp-session.server";
import { trafficRate } from "#/collector/traffic-rate";
import type { CounterReading, DiscardReason } from "#/collector/traffic-rate";
import type { Database } from "#/db/client.server";
import { device, deviceStatus, link, networkInterface, trafficSample } from "#/db/schema";
import { shortPortName } from "#/lib/port-names";
import { saveCdpNeighbors } from "#/orpc/topology/repository";

/*===== SNMP Poller =====*/
// Everything the collector reads over SNMP (PLAN.md 3.4):
// - discovery: a switch's ports (`ifName`, `ifAlias`, `ifHighSpeed`) into `interface`, its IOS version and model. Runs
//   the first time a switch is polled, after it reboots (an ifIndex can move), and hourly.
// - the fast poll (30 s): the ports on the map's links, so the map's traffic is at most half a minute old.
// - the slow poll (5 min): every other port, for the device page.
// - CDP (hourly per switch, and soon after a switch is added): each switch's neighbours into `cdp_neighbor`, to check
//   the links against and to add the ones both ends agree on (PLAN.md 3.9).
// A switch that fails SNMP for several fast polls in a row while it answers ping is `degraded`.

/** Switches polled at once. A 2960 answers SNMP at low priority; more in parallel only queues on the switches. */
const PARALLEL = 4;
/** Fast polls in a row without an SNMP answer before a switch that answers ping is `degraded` (~2 min). */
export const DEGRADED_AFTER_FAILURES = 4;
/** Discovery is repeated this often per switch, to catch renamed or re-described ports. */
const DISCOVERY_EVERY_MS = 60 * 60_000;
/** CDP is read this often per switch: neighbours change only when someone re-cables. */
const CDP_EVERY_MS = 60 * 60_000;

export const FAST_POLL_MS = 30_000;
export const SLOW_POLL_MS = 5 * 60_000;

/*===== Types =====*/
type PolledDevice = { id: number; name: string; address: string; state: string | null };

type KnownInterface = { id: number; ifIndex: number; ifName: string; operStatus: string | null };

/** What one round did, for the log and the heartbeat. */
export type PollSummary = {
  devices: number;
  answered: number;
  failed: number;
  samples: number;
  discarded: Partial<Record<DiscardReason, number>>;
};

export type SnmpPoller = {
  pollFast: () => Promise<PollSummary>;
  pollSlow: () => Promise<PollSummary>;
  /** Reads CDP on the switches due for it: not read in the last hour, or never (just added, or the collector restarted). */
  readCdp: () => Promise<PollSummary>;
  close: () => void;
};

/*===== Helpers =====*/
/** Runs `task` for every item, at most `limit` at a time. */
async function eachLimited<T>(items: T[], limit: number, task: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(limit, queue.length) }, async () => {
      while (queue.length > 0) await task(queue.shift()!);
    }),
  );
}

/**
 * Each physical port's Port-channel ifIndex, by the port's ifIndex: the LACP table, then the interface stack for a
 * channel that isn't in it. Never fails discovery: a switch that answers neither has no channels as far as the app knows.
 */
async function readChannelGroups(session: SnmpSession, names: Map<string, SnmpValue>): Promise<Map<string, number>> {
  const [lag, stack] = await Promise.all([
    session.walk(OID.dot3adAggPortAttachedAggID).catch(() => new Map<string, SnmpValue>()),
    session.walk(OID.ifStackStatus).catch(() => new Map<string, SnmpValue>()),
  ]);
  const groups = new Map<string, number>();
  for (const [index, value] of lag) {
    const group = asNumber(value);
    if (group && String(group) !== index) groups.set(index, group);
  }
  // `<higher>.<lower>` = 1 (active): the higher layer is a Port-channel only when its name says so.
  for (const [index, value] of stack) {
    const [higher, lower] = index.split(".");
    if (asNumber(value) !== 1 || groups.has(lower) || !/^Po\d/.test(asText(names.get(higher)) ?? "")) continue;
    groups.set(lower, Number(higher));
  }
  return groups;
}

/** `Cisco IOS Software, C2960 Software (...), Version 15.0(2)SE2, RELEASE SOFTWARE (fc1)` → `15.0(2)SE2`. */
export function iosVersion(sysDescr: string): string | null {
  return /Version ([^,\s]+)/.exec(sysDescr)?.[1] ?? null;
}

const emptySummary = (): PollSummary => ({ devices: 0, answered: 0, failed: 0, samples: 0, discarded: {} });

/*===== Poller =====*/
/**
 * Makes the poller. It keeps state between rounds (each port's last reading, the open sessions, failures in a row), so
 * make one per collector.
 *
 * @param targetOf Where a device's agent listens: its address on port 161, or a simulated switch's local port.
 */
export function createSnmpPoller({
  db,
  credentials,
  targetOf,
  log,
}: {
  db: Database;
  credentials: SnmpCredentials;
  targetOf: (device: { id: number; address: string }) => SnmpTarget;
  log: Logger;
}): SnmpPoller {
  const sessions = new Map<number, SnmpSession>();
  /** Per device: its ports by ifIndex, as the last discovery found them. */
  const interfaces = new Map<number, Map<number, KnownInterface>>();
  const discoveredAt = new Map<number, number>();
  const lastUptime = new Map<number, number>();
  const readings = new Map<number, CounterReading>();
  const failures = new Map<number, number>();
  const cdpReadAt = new Map<number, number>();

  /*------ Sessions ------*/
  const sessionFor = (entry: PolledDevice) => {
    let session = sessions.get(entry.id);
    if (!session) {
      session = openSnmpSession({ target: targetOf(entry), credentials });
      sessions.set(entry.id, session);
    }
    return session;
  };
  /** A session whose request failed is opened again next time: the agent may have restarted with a new engine. */
  const dropSession = (deviceId: number) => {
    sessions.get(deviceId)?.close();
    sessions.delete(deviceId);
  };

  /*------ Devices ------*/
  /**
   * The switches to poll: SNMP enabled, and not known to be off. A switch that doesn't answer ping can't answer SNMP
   * either, and asking would only wait for the timeouts.
   */
  async function pollableDevices(): Promise<PolledDevice[]> {
    const rows = await db
      .select({ id: device.id, name: device.name, address: device.mgmtIp, state: deviceStatus.state })
      .from(device)
      .leftJoin(deviceStatus, eq(deviceStatus.deviceId, device.id))
      .where(eq(device.snmpEnabled, true));
    for (const id of sessions.keys()) if (!rows.some((row) => row.id === id)) dropSession(id);
    return rows.filter((row) => row.state !== "down" && row.state !== "unreachable");
  }

  /*------ Discovery ------*/
  async function discover(entry: PolledDevice, session: SnmpSession): Promise<void> {
    const system = await session.get([OID.sysDescr, OID.sysUpTime, OID.entPhysicalModelName]);
    const [names, aliases, speeds, statuses] = await Promise.all([
      session.walk(OID.ifName),
      session.walk(OID.ifAlias),
      session.walk(OID.ifHighSpeed),
      session.walk(OID.ifOperStatus),
    ]);
    const groups = await readChannelGroups(session, names);

    const now = new Date();
    const rows = [...names].flatMap(([index, name]) => {
      const ifName = asText(name);
      if (!ifName) return [];
      const status = asNumber(statuses.get(index));
      const operStatus = status === null ? null : (OPER_STATUS[status] ?? String(status));
      const group = groups.get(index);
      return [
        {
          deviceId: entry.id,
          ifIndex: Number(index),
          ifName,
          ifAlias: asText(aliases.get(index)) ?? "",
          speedMbps: asNumber(speeds.get(index)),
          operStatus,
          lastUpAt: operStatus === "up" ? now : null,
          channel: group ? (asText(names.get(String(group))) ?? null) : null,
          lastSeenAt: now,
        },
      ];
    });

    const sysDescr = asText(system.get(OID.sysDescr)) ?? "";
    const model = asText(system.get(OID.entPhysicalModelName))?.trim();
    const uptime = asNumber(system.get(OID.sysUpTime));

    const saved = await db.transaction(async (tx) => {
      const version = iosVersion(sysDescr);
      if (version || model) {
        await tx
          .update(device)
          .set({ ...(version && { osVersion: version }), ...(model && { model }) })
          .where(eq(device.id, entry.id));
      }
      if (rows.length === 0) return [];
      return tx
        .insert(networkInterface)
        .values(rows)
        .onConflictDoUpdate({
          target: [networkInterface.deviceId, networkInterface.ifIndex],
          set: {
            ifName: sql`excluded.if_name`,
            ifAlias: sql`excluded.if_alias`,
            speedMbps: sql`excluded.speed_mbps`,
            operStatus: sql`excluded.oper_status`,
            // A port that isn't up now keeps the time it last was.
            lastUpAt: sql`coalesce(excluded.last_up_at, ${networkInterface.lastUpAt})`,
            channel: sql`excluded.channel`,
            lastSeenAt: sql`excluded.last_seen_at`,
          },
        })
        .returning({
          id: networkInterface.id,
          ifIndex: networkInterface.ifIndex,
          ifName: networkInterface.ifName,
          operStatus: networkInterface.operStatus,
        });
    });

    interfaces.set(entry.id, new Map(saved.map((row) => [row.ifIndex, row])));
    discoveredAt.set(entry.id, Date.now());
    if (uptime !== null) lastUptime.set(entry.id, uptime);
    log.debug({ device: entry.name, ports: saved.length }, "snmp discovery");
  }

  const discoveryDue = (deviceId: number) =>
    !interfaces.has(deviceId) || Date.now() - (discoveredAt.get(deviceId) ?? 0) > DISCOVERY_EVERY_MS;

  /*------ Map Ports ------*/
  /** The ports on the map's links (both ends, and a port-channel's members), by device: the fast poll's ports. */
  async function mapPorts(): Promise<Map<number, Set<string>>> {
    const rows = await db
      .select({ a: link.aDeviceId, aPort: link.aPort, b: link.bDeviceId, bPort: link.bPort, members: link.members })
      .from(link);
    const ports = new Map<number, Set<string>>();
    const add = (deviceId: number | null, names: (string | null | undefined)[]) => {
      if (deviceId === null) return;
      const set = ports.get(deviceId) ?? new Set();
      for (const name of names) if (name) set.add(name);
      ports.set(deviceId, set);
    };
    for (const row of rows) {
      add(row.a, [row.aPort, ...(row.members?.a ?? [])]);
      add(row.b, [row.bPort, ...(row.members?.b ?? [])]);
    }
    return ports;
  }

  /*------ Counters ------*/
  type DeviceResult = {
    samples: (typeof trafficSample.$inferInsert)[];
    statusChanges: { id: number; operStatus: string }[];
    /** The ports read `up` this round: their `last_up_at` moves to now. */
    upIds: number[];
    discarded: DiscardReason[];
    uptime: number | null;
  };

  /** Reads the counters of `ports` on one switch and turns them into rates against their previous readings. */
  async function readCounters({
    session,
    ports,
    intervalMs,
  }: {
    session: SnmpSession;
    ports: KnownInterface[];
    intervalMs: number;
  }): Promise<DeviceResult> {
    const columns = [OID.ifHCInOctets, OID.ifHCOutOctets, OID.ifOperStatus, OID.ifInErrors, OID.ifOutErrors];
    const values = await session.get([
      OID.sysUpTime,
      ...ports.flatMap((port) => columns.map((column) => `${column}.${port.ifIndex}`)),
    ]);
    const at = Date.now();
    const uptime = asNumber(values.get(OID.sysUpTime));
    const read = (column: string, port: KnownInterface): SnmpValue | undefined =>
      values.get(`${column}.${port.ifIndex}`);

    const result: DeviceResult = { samples: [], statusChanges: [], upIds: [], discarded: [], uptime };
    for (const port of ports) {
      const inOctets = asBigInt(read(OID.ifHCInOctets, port));
      const outOctets = asBigInt(read(OID.ifHCOutOctets, port));
      const status = asNumber(read(OID.ifOperStatus, port));
      const operStatus = status === null ? null : (OPER_STATUS[status] ?? String(status));
      if (operStatus && operStatus !== port.operStatus) {
        result.statusChanges.push({ id: port.id, operStatus });
        port.operStatus = operStatus;
      }
      if (operStatus === "up") result.upIds.push(port.id);
      // A port without 64-bit counters (a VLAN interface on some IOS versions) has no traffic to show.
      if (inOctets === null || outOctets === null) continue;

      const current: CounterReading = {
        at,
        uptimeTicks: uptime,
        inOctets,
        outOctets,
        inErrors: asNumber(read(OID.ifInErrors, port)),
        outErrors: asNumber(read(OID.ifOutErrors, port)),
      };
      const previous = readings.get(port.id);
      readings.set(port.id, current);
      if (!previous) continue;
      const rate = trafficRate({ previous, current, intervalMs });
      if (!rate.ok) {
        result.discarded.push(rate.reason);
        continue;
      }
      result.samples.push({
        interfaceId: port.id,
        ts: new Date(at),
        inBps: rate.rate.inBps,
        outBps: rate.rate.outBps,
        inErr: rate.rate.inErr,
        outErr: rate.rate.outErr,
      });
    }
    return result;
  }

  /*------ Rounds ------*/
  /**
   * One poll round over every pollable switch: discovery first where it's due, then the counters of the ports
   * `portsOf` picks. Writes the samples, the ports whose status changed, and each switch's SNMP time and uptime.
   */
  async function pollRound({
    intervalMs,
    portsOf,
    countFailures,
  }: {
    intervalMs: number;
    portsOf: (deviceId: number, known: KnownInterface[]) => KnownInterface[];
    /** Whether a failure counts toward `degraded`: only the fast poll's, so the count means "in a row, 30 s apart". */
    countFailures: boolean;
  }): Promise<PollSummary> {
    const devices = await pollableDevices();
    const summary = { ...emptySummary(), devices: devices.length };
    const results: { entry: PolledDevice; result: DeviceResult }[] = [];
    const failed: PolledDevice[] = [];

    await eachLimited(devices, PARALLEL, async (entry) => {
      const session = sessionFor(entry);
      try {
        if (discoveryDue(entry.id)) await discover(entry, session);
        const ports = portsOf(entry.id, [...(interfaces.get(entry.id)?.values() ?? [])]);
        const result = await readCounters({ session, ports, intervalMs });
        // The uptime went back: the switch rebooted, and its ifIndexes may have moved. Find its ports again.
        const previousUptime = lastUptime.get(entry.id);
        if (result.uptime !== null && previousUptime !== undefined && result.uptime < previousUptime) {
          discoveredAt.delete(entry.id);
          log.info({ device: entry.name }, "switch rebooted: discovering its ports again");
        }
        if (result.uptime !== null) lastUptime.set(entry.id, result.uptime);
        results.push({ entry, result });
      } catch (error) {
        dropSession(entry.id);
        failed.push(entry);
        log.debug({ device: entry.name, err: error }, "snmp poll failed");
      }
    });

    /*------ Write ------*/
    const now = new Date();
    const samples = results.flatMap(({ result }) => result.samples);
    const upIds = results.flatMap(({ result }) => result.upIds);
    // Every switch whose `device_status` row this round writes. Locked first, in device_id order, the same order the
    // ping round's upsert takes them: two writers that take rows in different orders deadlock, and one of the rounds
    // is lost. Holding them for the whole transaction also makes the fast and slow polls take turns.
    const statusIds = [...results.map(({ entry }) => entry.id), ...(countFailures ? failed.map(({ id }) => id) : [])];
    await db.transaction(async (tx) => {
      if (statusIds.length > 0) {
        await tx
          .select({ id: deviceStatus.deviceId })
          .from(deviceStatus)
          .where(inArray(deviceStatus.deviceId, statusIds))
          .orderBy(deviceStatus.deviceId)
          .for("update");
      }
      if (samples.length > 0) await tx.insert(trafficSample).values(samples).onConflictDoNothing();
      if (upIds.length > 0) {
        await tx.update(networkInterface).set({ lastUpAt: now }).where(inArray(networkInterface.id, upIds));
      }
      for (const { result } of results) {
        for (const change of result.statusChanges) {
          await tx
            .update(networkInterface)
            .set({ operStatus: change.operStatus })
            .where(eq(networkInterface.id, change.id));
        }
      }
      for (const { entry, result } of results) {
        await tx
          .update(deviceStatus)
          .set({
            lastSnmpAt: now,
            ...(result.uptime !== null && { sysUptimeSeconds: Math.floor(result.uptime / 100) }),
          })
          .where(eq(deviceStatus.deviceId, entry.id));
      }
      if (countFailures) await updateDegraded({ tx, answered: results.map(({ entry }) => entry), failed });
    });

    summary.answered = results.length;
    summary.failed = failed.length;
    summary.samples = samples.length;
    for (const reason of results.flatMap(({ result }) => result.discarded)) {
      summary.discarded[reason] = (summary.discarded[reason] ?? 0) + 1;
    }
    return summary;
  }

  /*------ Degraded ------*/
  /**
   * Counts failures in a row and moves switches between `up` and `degraded` (PLAN.md 3.3). Only those two states:
   * `down` and `unreachable` belong to the pinger, which leaves `degraded` alone while the switch answers ping.
   */
  async function updateDegraded({
    tx,
    answered,
    failed,
  }: {
    tx: Parameters<Parameters<Database["transaction"]>[0]>[0];
    answered: PolledDevice[];
    failed: PolledDevice[];
  }): Promise<void> {
    for (const entry of answered) failures.delete(entry.id);
    const recovered = answered.filter((entry) => entry.state === "degraded").map((entry) => entry.id);

    const degraded: number[] = [];
    for (const entry of failed) {
      const count = (failures.get(entry.id) ?? 0) + 1;
      failures.set(entry.id, count);
      if (count >= DEGRADED_AFTER_FAILURES && entry.state === "up") degraded.push(entry.id);
    }

    const now = new Date();
    if (recovered.length > 0) {
      await tx
        .update(deviceStatus)
        .set({ state: "up", since: now })
        .where(and(inArray(deviceStatus.deviceId, recovered), eq(deviceStatus.state, "degraded")));
    }
    if (degraded.length > 0) {
      await tx
        .update(deviceStatus)
        .set({ state: "degraded", since: now })
        .where(and(inArray(deviceStatus.deviceId, degraded), eq(deviceStatus.state, "up")));
      log.warn(
        { devices: failed.filter((entry) => degraded.includes(entry.id)).map((entry) => entry.name) },
        "snmp failing: degraded",
      );
    }
  }

  /*------ CDP ------*/
  async function readCdpOf(entry: PolledDevice, session: SnmpSession): Promise<number> {
    const [ids, ports, platforms, addresses] = await Promise.all([
      session.walk(OID.cdpCacheDeviceId),
      session.walk(OID.cdpCacheDevicePort),
      session.walk(OID.cdpCachePlatform),
      session.walk(OID.cdpCacheAddress),
    ]);
    const known = interfaces.get(entry.id);
    const now = new Date();
    const rows = [...ids].flatMap(([index, value]) => {
      const remoteDeviceId = asText(value)?.trim();
      const localPort = known?.get(Number(index.split(".")[0]))?.ifName;
      if (!remoteDeviceId || !localPort) return [];
      const remotePort = asText(ports.get(index));
      return [
        {
          deviceId: entry.id,
          localPort,
          remoteDeviceId,
          remoteIp: asIpv4(addresses.get(index)),
          remotePort: remotePort ? shortPortName(remotePort) : null,
          remotePlatform: asText(platforms.get(index))?.trim() ?? null,
          lastSeenAt: now,
        },
      ];
    });
    await saveCdpNeighbors({ db, rows });
    return rows.length;
  }

  /*------ One Round at a Time ------*/
  // The loops run on their own timers, but two rounds at once would discover the same switch twice and compare one
  // round's uptime against the other's (a false reboot). A round waits for the one in progress.
  let queue: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(round: () => Promise<T>): Promise<T> => {
    const result = queue.then(round, round);
    queue = result.catch(() => {});
    return result;
  };

  /*------ Public ------*/
  return {
    pollFast: () =>
      exclusive(async () => {
        const ports = await mapPorts();
        return pollRound({
          intervalMs: FAST_POLL_MS,
          countFailures: true,
          portsOf: (deviceId, known) => known.filter((port) => ports.get(deviceId)?.has(port.ifName)),
        });
      }),
    pollSlow: () =>
      exclusive(async () => {
        const ports = await mapPorts();
        return pollRound({
          intervalMs: SLOW_POLL_MS,
          countFailures: false,
          portsOf: (deviceId, known) => known.filter((port) => !ports.get(deviceId)?.has(port.ifName)),
        });
      }),
    readCdp: () =>
      exclusive(async () => {
        const devices = (await pollableDevices()).filter(
          (entry) => Date.now() - (cdpReadAt.get(entry.id) ?? 0) > CDP_EVERY_MS,
        );
        const summary = { ...emptySummary(), devices: devices.length };
        await eachLimited(devices, PARALLEL, async (entry) => {
          const session = sessionFor(entry);
          try {
            if (discoveryDue(entry.id)) await discover(entry, session);
            // Awaited first: `+=` around an await would add to a total the other switches changed meanwhile.
            const neighbors = await readCdpOf(entry, session);
            cdpReadAt.set(entry.id, Date.now());
            summary.samples += neighbors;
            summary.answered += 1;
          } catch (error) {
            dropSession(entry.id);
            summary.failed += 1;
            log.debug({ device: entry.name, err: error }, "cdp read failed");
          }
        });
        return summary;
      }),
    close: () => {
      // Deleting the entry being visited is safe in a Map's iteration.
      for (const id of sessions.keys()) dropSession(id);
    },
  };
}
