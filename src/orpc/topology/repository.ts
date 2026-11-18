import { and, asc, desc, eq, gt, isNotNull, isNull, max, sql } from "drizzle-orm";

import type { Database } from "#/db/client.server";
import { building, cdpNeighbor, device, deviceStatus, link, networkInterface, topologyIgnore } from "#/db/schema";

/*===== Topology Queries =====*/

/** CDP entries older than this are from before the last hourly read: the neighbour is gone. */
const CURRENT_CDP_HOURS = 3;

export function findDriftDevices({ db }: { db: Database }) {
  return db
    .select({
      id: device.id,
      name: device.name,
      mgmtIp: device.mgmtIp,
      kind: device.kind,
      snmpEnabled: device.snmpEnabled,
      parentDeviceId: device.parentDeviceId,
      buildingId: device.buildingId,
    })
    .from(device);
}

export function findDriftLinks({ db }: { db: Database }) {
  return db
    .select({
      id: link.id,
      aDeviceId: link.aDeviceId,
      aPort: link.aPort,
      bDeviceId: link.bDeviceId,
      bPort: link.bPort,
      members: link.members,
    })
    .from(link)
    .orderBy(link.id);
}

/** The ports SNMP put in a Port-channel at the last discovery. */
export function findChannels({ db }: { db: Database }) {
  return db
    .select({
      deviceId: networkInterface.deviceId,
      port: networkInterface.ifName,
      channel: sql<string>`${networkInterface.channel}`,
    })
    .from(networkInterface)
    .where(isNotNull(networkInterface.channel));
}

export function findCurrentNeighbors({ db, now }: { db: Database; now: Date }) {
  return db
    .select({
      deviceId: cdpNeighbor.deviceId,
      localPort: cdpNeighbor.localPort,
      remoteDeviceId: cdpNeighbor.remoteDeviceId,
      remoteIp: cdpNeighbor.remoteIp,
      remotePort: cdpNeighbor.remotePort,
      remotePlatform: cdpNeighbor.remotePlatform,
    })
    .from(cdpNeighbor)
    .where(gt(cdpNeighbor.lastSeenAt, new Date(now.getTime() - CURRENT_CDP_HOURS * 3600_000)))
    .orderBy(cdpNeighbor.deviceId, cdpNeighbor.localPort);
}

export async function findLastCdpRead({ db }: { db: Database }): Promise<Date | null> {
  const [row] = await db.select({ at: max(cdpNeighbor.lastSeenAt) }).from(cdpNeighbor);
  return row?.at ?? null;
}

export function findIgnored({ db }: { db: Database }) {
  return db
    .select({ key: topologyIgnore.key, summary: topologyIgnore.summary, ignoredAt: topologyIgnore.ignoredAt })
    .from(topologyIgnore)
    .orderBy(desc(topologyIgnore.ignoredAt));
}

export async function insertIgnore({
  db,
  key,
  summary,
  userId,
}: {
  db: Database;
  key: string;
  summary: string;
  userId: string;
}): Promise<void> {
  await db.insert(topologyIgnore).values({ key, summary, ignoredBy: userId }).onConflictDoNothing();
}

export async function deleteIgnore({ db, key }: { db: Database; key: string }): Promise<void> {
  await db.delete(topologyIgnore).where(eq(topologyIgnore.key, key));
}

export async function updateLinkPort({
  db,
  linkId,
  side,
  port,
}: {
  db: Database;
  linkId: number;
  side: "a" | "b";
  port: string;
}): Promise<void> {
  await db
    .update(link)
    .set(side === "a" ? { aPort: port } : { bPort: port })
    .where(eq(link.id, linkId));
}

/** Turns a link into a port-channel: both ends' ports become the channels, with their members. */
export async function updateLinkEnds({
  db,
  linkId,
  aPort,
  bPort,
  members,
}: {
  db: Database;
  linkId: number;
  aPort: string;
  bPort: string;
  members: { a: string[]; b: string[] };
}): Promise<void> {
  await db.update(link).set({ aPort, bPort, members }).where(eq(link.id, linkId));
}

export async function insertLink({
  db,
  values,
}: {
  db: Database;
  values: {
    aDeviceId: number;
    aPort: string;
    bDeviceId: number;
    bPort: string;
    kind: string;
    /** A port-channel's members; absent for one cable. */
    members?: { a: string[]; b: string[] };
  };
}): Promise<void> {
  await db.insert(link).values({ ...values, measureSide: "a" });
}

/*===== Storing CDP =====*/

/**
 * Stores a switch's CDP neighbours as read (the collector's SNMP read, or the add flow's `show cdp neighbors detail`):
 * a neighbour seen before keeps its first sighting and gets the new facts.
 */
export async function saveCdpNeighbors({
  db,
  rows,
}: {
  db: Database;
  rows: Array<typeof cdpNeighbor.$inferInsert>;
}): Promise<void> {
  if (rows.length === 0) return;
  await db
    .insert(cdpNeighbor)
    .values(rows)
    .onConflictDoUpdate({
      target: [cdpNeighbor.deviceId, cdpNeighbor.localPort, cdpNeighbor.remoteDeviceId],
      set: {
        remoteIp: sql`excluded.remote_ip`,
        remotePort: sql`excluded.remote_port`,
        remotePlatform: sql`excluded.remote_platform`,
        lastSeenAt: sql`excluded.last_seen_at`,
      },
    });
}

/*===== Network Tree =====*/

/** Every device with what the tree page shows beside it: its building and state. */
export function findTreeDevices({ db }: { db: Database }) {
  return db
    .select({
      id: device.id,
      name: device.name,
      mgmtIp: device.mgmtIp,
      kind: device.kind,
      icon: device.icon,
      parentDeviceId: device.parentDeviceId,
      buildingName: building.name,
      state: deviceStatus.state,
    })
    .from(device)
    .leftJoin(building, eq(building.id, device.buildingId))
    .leftJoin(deviceStatus, eq(deviceStatus.deviceId, device.id))
    .orderBy(asc(device.name));
}

/** Every port's speed, to prefer the faster of two equal paths. */
export function findPortSpeeds({ db }: { db: Database }) {
  return db
    .select({
      deviceId: networkInterface.deviceId,
      ifName: networkInterface.ifName,
      speedMbps: networkInterface.speedMbps,
    })
    .from(networkInterface);
}

/**
 * Holds the tree's lock until the transaction ends: the collector and an admin's edit may both apply it at once, and
 * each change must be recorded once.
 */
export async function lockNetworkTree({ db }: { db: Database }): Promise<void> {
  await db.execute(sql`select pg_advisory_xact_lock(hashtext('network_tree'))`);
}

/**
 * Sets a device's upstream device, if it is still `from`.
 *
 * @returns Whether it changed.
 */
export async function moveParent({
  db,
  deviceId,
  from,
  to,
}: {
  db: Database;
  deviceId: number;
  from: number | null;
  to: number | null;
}): Promise<boolean> {
  const rows = await db
    .update(device)
    .set({ parentDeviceId: to })
    .where(
      and(eq(device.id, deviceId), from === null ? isNull(device.parentDeviceId) : eq(device.parentDeviceId, from)),
    )
    .returning({ id: device.id });
  return rows.length > 0;
}
