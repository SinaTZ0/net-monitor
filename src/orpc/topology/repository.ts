import { and, desc, eq, gt, isNull, max } from "drizzle-orm";

import type { Database } from "#/db/client.server";
import { cdpNeighbor, device, link, topologyIgnore } from "#/db/schema";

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

export async function insertLink({
  db,
  values,
}: {
  db: Database;
  values: { aDeviceId: number; aPort: string; bDeviceId: number; bPort: string; kind: string };
}): Promise<void> {
  await db.insert(link).values({ ...values, measureSide: "a" });
}

/** Sets a device's upstream device, unless an admin already picked one. */
export async function setParentIfEmpty({
  db,
  deviceId,
  parentDeviceId,
}: {
  db: Database;
  deviceId: number;
  parentDeviceId: number;
}): Promise<void> {
  await db
    .update(device)
    .set({ parentDeviceId })
    .where(and(eq(device.id, deviceId), isNull(device.parentDeviceId)));
}
