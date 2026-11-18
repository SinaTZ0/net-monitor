import type { Database } from "#/db/client.server";
import type { PortMac } from "#/db/schema";
import { isApIcon, isHubIcon } from "#/lib/network-constants";
import { findFetchStatus } from "#/orpc/config/repository";
import { archiveAccount, targetOf } from "#/orpc/config/service";
import { ConfigFetchError, execOnce } from "#/orpc/config/ssh.server";
import { saveMacSightings } from "#/orpc/host/repository";
import { HUB_WINDOW_DAYS } from "#/orpc/hub/contract";
import type { HubList, HubPort } from "#/orpc/hub/contract";
import { groupByPort, isVirtualMac, judgePort, parseMacTable } from "#/orpc/hub/mac-table";
import {
  deleteHubNote,
  deleteMacPorts,
  findCdpPorts,
  findDeviceMacPorts,
  findHubDevice,
  findHubSwitches,
  findHubSwitchIds,
  findLinkPorts,
  findMacPorts,
  markMacReadsQueued,
  saveMacRead,
  startMacPort,
  updateMacPort,
  upsertHubNote,
} from "#/orpc/hub/repository";
import { readPortConfig } from "#/orpc/jack/port-config";
import { findLatestConfigs } from "#/orpc/jack/repository";

/*===== Hub Finder =====*/

const DAY_MS = 86_400_000;
/** A CDP neighbour reported within this long still counts. */
const CDP_RECENT_MS = 30 * DAY_MS;

/** CDP platforms of IP phones (`Cisco IP Phone 7942`) and access points (`cisco AIR-CAP2702I-E-K9`, `C9120AXI`). */
const PHONE_PLATFORM = /phone/i;
const AP_PLATFORM = /\bAIR-|\bC91\d\dAX|access point/i;

const portKey = (deviceId: number, port: string) => `${deviceId}:${port}`;

/**
 * What each port of these devices has behind it, from the map's links and CDP:
 * - `skipped`: a switch, core or router (a link toward one, or one CDP sees), or a link out of what is monitored. No
 *   host sits on such a port, so both tools leave it out.
 * - `aps`: an access point (an other device with the `wifi` icon linked there, or one CDP sees). Its wireless clients
 *   show on the port.
 * - `hubs`: a hub an admin added (an other device with the `network` icon linked there). The devices behind it show on
 *   the port.
 * A port with another kind of other device on it (a printer) is a plain access port.
 */
export async function portRoles({ db, deviceIds, now }: { db: Database; deviceIds: number[]; now: Date }) {
  const [links, cdp] = await Promise.all([
    findLinkPorts({ db, deviceIds }),
    findCdpPorts({ db, deviceIds, since: new Date(now.getTime() - CDP_RECENT_MS) }),
  ]);
  const skipped = new Set<string>();
  const aps = new Set<string>();
  const hubs = new Set<string>();
  for (const entry of links) {
    const key = portKey(entry.deviceId, entry.port);
    if (entry.far === null || entry.far.kind !== "other") skipped.add(key);
    else if (isApIcon(entry.far.icon)) aps.add(key);
    else if (isHubIcon(entry.far.icon)) hubs.add(key);
  }
  for (const entry of cdp) {
    const key = portKey(entry.deviceId, entry.port);
    if (AP_PLATFORM.test(entry.platform ?? "")) aps.add(key);
    else if (!PHONE_PLATFORM.test(entry.platform ?? "")) skipped.add(key);
  }
  return { skipped, aps, hubs };
}

/*===== Reading a Switch =====*/

const COMMANDS = ["show mac address-table dynamic", "show mac-address-table dynamic"];

export type ReadOutcome =
  | { kind: "read"; ports: number }
  | { kind: "failed"; reason: string }
  /** No account, or the device's SSH is off. */
  | { kind: "off" }
  | { kind: "not-found" };

/**
 * Reads one switch's MAC table and updates its ports: a port with more than one MAC is listed (or its sighting
 * renewed), a listed port with fewer has what it holds now updated, and a port that turned out to be an uplink or a
 * trunk is dropped. Every access port's MACs are recorded too (`mac_seen`, for find a host). Records the attempt either
 * way. Safe to run twice.
 *
 * Signs in with the monitor's own account and the host key the config archive pinned; with none pinned yet, the
 * first one offered is taken, as the archive does, but not pinned (only the archive pins).
 *
 * @param exec Replaces the SSH command (tests).
 */
export async function readSwitchMacs({
  db,
  deviceId,
  now = new Date(),
  exec = execOnce,
  account = archiveAccount(),
}: {
  db: Database;
  deviceId: number;
  now?: Date;
  exec?: typeof execOnce;
  account?: ReturnType<typeof archiveAccount>;
}): Promise<ReadOutcome> {
  const target = await findHubDevice({ db, deviceId });
  if (!target) return { kind: "not-found" };
  if (!account || !target.sshEnabled) return { kind: "off" };

  /*------ The Table ------*/
  const status = await findFetchStatus({ db, deviceId });
  let output = "";
  try {
    // Older IOS (12.1 on a 2950) spells it with a hyphen and rejects the other.
    for (const command of COMMANDS) {
      ({ output } = await exec({
        target: targetOf(target),
        credentials: account,
        command,
        hostKey: status?.hostKey ?? null,
      }));
      if (!output.includes("% Invalid input")) break;
    }
    if (output.includes("% Invalid input")) throw new ConfigFetchError("the switch has no `show mac address-table`");
  } catch (error) {
    const reason = error instanceof ConfigFetchError ? error.message : "the read failed unexpectedly";
    await saveMacRead({ db, deviceId, at: now, error: reason });
    if (!(error instanceof ConfigFetchError)) throw error;
    return { kind: "failed", reason };
  }

  /*------ Ports ------*/
  const [config] = await findLatestConfigs({ db, deviceIds: [deviceId] });
  const trunks = new Set(config ? readPortConfig(config.content).trunkPorts : []);
  const { skipped } = await portRoles({ db, deviceIds: [deviceId], now });
  const isAccessPort = (port: string) =>
    /^(Gi|Fa|Te|Tw|Fi|Et)\d/.test(port) && !trunks.has(port) && !skipped.has(portKey(deviceId, port));

  const held = groupByPort(parseMacTable(output));
  const multi = [...held].filter(([port, macs]) => isAccessPort(port) && macs.length > 1);
  const windowStart = now.getTime() - HUB_WINDOW_DAYS * DAY_MS;

  await db.transaction(async (tx) => {
    const listed = new Map((await findDeviceMacPorts({ db: tx, deviceId })).map((row) => [row.port, row]));
    for (const [port, macs] of multi) {
      const row = listed.get(port);
      if (!row || row.lastSeenAt.getTime() < windowStart) {
        await startMacPort({ db: tx, deviceId, port, macs, at: now });
        continue;
      }
      await updateMacPort({ db: tx, id: row.id, macs, at: now, seen: true, peak: macs.length > row.peakMacs.length });
    }
    const multiPorts = new Set(multi.map(([port]) => port));
    const dropped: number[] = [];
    for (const row of listed.values()) {
      if (multiPorts.has(row.port)) continue;
      if (!isAccessPort(row.port)) dropped.push(row.id);
      else
        await updateMacPort({ db: tx, id: row.id, macs: held.get(row.port) ?? [], at: now, seen: false, peak: false });
    }
    await deleteMacPorts({ db: tx, ids: dropped });
    // Every access port's MACs, not only the busy ones: where each machine is, for find a host.
    const sightings = [...held]
      .filter(([port]) => isAccessPort(port))
      .flatMap(([port, macs]) => macs.map((entry) => ({ port, ...entry })));
    await saveMacSightings({ db: tx, deviceId, entries: sightings, at: now });
    await saveMacRead({ db: tx, deviceId, at: now, error: null });
  });
  return { kind: "read", ports: multi.length };
}

/*===== The List =====*/

const withVirtual = (macs: PortMac[]) => macs.map((entry) => ({ ...entry, virtual: isVirtualMac(entry.mac) }));

/** Every switch the finder reads, and the ports that held more than one MAC within the window, most MACs first. */
export async function listHubs({ db, now = new Date() }: { db: Database; now?: Date }): Promise<HubList> {
  const [switches, rows] = await Promise.all([
    findHubSwitches({ db }),
    findMacPorts({ db, since: new Date(now.getTime() - HUB_WINDOW_DAYS * DAY_MS) }),
  ]);
  const deviceIds = [...new Set(rows.map((row) => row.deviceId))];
  const [configs, roles] = await Promise.all([findLatestConfigs({ db, deviceIds }), portRoles({ db, deviceIds, now })]);
  const portConfigs = new Map(configs.map((entry) => [entry.deviceId, readPortConfig(entry.content)]));

  // An access point's or an added hub's port holds many MACs by design: not a hub to find.
  const left = [roles.skipped, roles.aps, roles.hubs];
  const ports = rows
    .filter((row) => !left.some((set) => set.has(portKey(row.deviceId, row.port))))
    .map((row): HubPort => {
      const settings = portConfigs.get(row.deviceId);
      const accessVlan = settings?.vlans[row.port];
      const voiceVlan = settings?.voiceVlans[row.port];
      return {
        deviceId: row.deviceId,
        port: row.port,
        kind: judgePort({ macs: row.peakMacs, accessVlan, voiceVlan }),
        macs: withVirtual(row.macs),
        readAt: row.readAt,
        peakMacs: withVirtual(row.peakMacs),
        peakAt: row.peakAt,
        firstSeenAt: row.firstSeenAt,
        lastSeenAt: row.lastSeenAt,
        accessVlan: accessVlan ?? null,
        voiceVlan: voiceVlan ?? null,
        description: row.description || null,
        jack: row.jack,
        note: row.note === null || row.notedAt === null ? null : { text: row.note, at: row.notedAt },
      };
    })
    .toSorted(
      (a, b) =>
        b.peakMacs.length - a.peakMacs.length ||
        b.lastSeenAt.getTime() - a.lastSeenAt.getTime() ||
        a.port.localeCompare(b.port, "en", { numeric: true }),
    );

  return {
    now,
    accountSet: archiveAccount() !== null,
    switches: switches.map((row) => ({
      id: row.id,
      name: row.name,
      buildingId: row.buildingId,
      buildingName: row.buildingName,
      areaName: row.areaName,
      readAt: row.readAt,
      error: row.error,
      reading: row.queuedAt !== null && (row.attemptedAt === null || row.attemptedAt < row.queuedAt),
    })),
    ports,
  };
}

/*===== Reading Now =====*/

/** The switches a read now covers, marked as queued; the caller queues their reads. */
export async function startReads({
  db,
  buildingId,
  now = new Date(),
}: {
  db: Database;
  buildingId?: number;
  now?: Date;
}) {
  const deviceIds = await findHubSwitchIds({ db, buildingId });
  await markMacReadsQueued({ db, deviceIds, at: now });
  return deviceIds;
}

/** Every switch the finder reads (the half-hourly round). */
export const allHubSwitchIds = (db: Database) => findHubSwitchIds({ db });

/*===== Notes =====*/

export type NoteResult = { kind: "ok"; note: string | null } | { kind: "not-found" };

/** Marks a port as expected with a note, or removes the mark when `note` is empty (already trimmed by the contract). */
export async function noteHubPort({
  db,
  deviceId,
  port,
  note,
  userId,
}: {
  db: Database;
  deviceId: number;
  port: string;
  note: string;
  userId: string;
}): Promise<NoteResult> {
  if (!(await findHubDevice({ db, deviceId }))) return { kind: "not-found" };
  if (note === "") {
    await deleteHubNote({ db, deviceId, port });
    return { kind: "ok", note: null };
  }
  await upsertHubNote({ db, deviceId, port, note, userId });
  return { kind: "ok", note };
}
