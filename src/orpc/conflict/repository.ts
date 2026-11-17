import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";

import type { Database } from "#/db/client.server";
import { arpChange, arpEntry, arpRead, device, event, ipConflictNote } from "#/db/schema";

/*===== IP Conflict Queries =====*/

/**
 * The cores' ARP changes since `from` of the IPs that changed at least twice on one core since then: a single change is
 * never a conflict (`findConflicts`), and a network with DHCP has many of those. Oldest first, at most `limit`.
 */
export async function findRepeatedChanges({ db, from, limit }: { db: Database; from: Date; limit: number }) {
  return db
    .select({
      deviceId: arpChange.deviceId,
      ip: arpChange.ip,
      fromMac: arpChange.fromMac,
      toMac: arpChange.toMac,
      fromSeenAt: arpChange.fromSeenAt,
      at: arpChange.at,
    })
    .from(arpChange)
    .where(
      and(
        gte(arpChange.at, from),
        sql`(${arpChange.deviceId}, ${arpChange.ip}) in (
          select device_id, ip from ${arpChange} where at >= ${from.toISOString()}
          group by device_id, ip having count(*) >= 2)`,
      ),
    )
    .orderBy(asc(arpChange.at), asc(arpChange.id))
    .limit(limit);
}

/** One core's ARP changes of these IPs since `from`, for the alert raised by an ARP read. */
export async function findChangesOfIps({
  db,
  deviceId,
  ips,
  from,
}: {
  db: Database;
  deviceId: number;
  ips: string[];
  from: Date;
}) {
  if (ips.length === 0) return [];
  return db
    .select({
      deviceId: arpChange.deviceId,
      ip: arpChange.ip,
      fromMac: arpChange.fromMac,
      toMac: arpChange.toMac,
      fromSeenAt: arpChange.fromSeenAt,
      at: arpChange.at,
    })
    .from(arpChange)
    .where(and(eq(arpChange.deviceId, deviceId), inArray(arpChange.ip, ips), gte(arpChange.at, from)));
}

/** Every core's ARP rows of these IPs: which MAC had each IP last, and on which interface. */
export async function findArpRowsOfIps({ db, ips }: { db: Database; ips: string[] }) {
  if (ips.length === 0) return [];
  return db
    .select({
      deviceId: arpEntry.deviceId,
      ip: arpEntry.ip,
      mac: arpEntry.mac,
      interface: arpEntry.interface,
      vlan: arpEntry.vlan,
      lastSeenAt: arpEntry.lastSeenAt,
    })
    .from(arpEntry)
    .where(inArray(arpEntry.ip, ips))
    .orderBy(desc(arpEntry.lastSeenAt));
}

/** The cores whose ARP table is read (kind core, SSH on), with their names and last read. */
export async function findCoreReads({ db }: { db: Database }) {
  return db
    .select({
      id: device.id,
      name: device.name,
      queuedAt: arpRead.queuedAt,
      attemptedAt: arpRead.attemptedAt,
      readAt: arpRead.readAt,
      error: arpRead.error,
    })
    .from(device)
    .leftJoin(arpRead, eq(arpRead.deviceId, device.id))
    .where(and(eq(device.kind, "core"), eq(device.sshEnabled, true)))
    .orderBy(device.name);
}

/** Names of these devices (the cores of the conflicts found, some may no longer be read). */
export async function findDeviceNames({ db, ids }: { db: Database; ids: number[] }) {
  if (ids.length === 0) return new Map<number, string>();
  const rows = await db.select({ id: device.id, name: device.name }).from(device).where(inArray(device.id, ids));
  return new Map(rows.map((row) => [row.id, row.name]));
}

/*===== Alerts =====*/

/** Whether an `ip_conflict` event for this IP was raised since `since`: one alert per IP per few hours. */
export async function hasConflictEventSince({ db, ip, since }: { db: Database; ip: string; since: Date }) {
  const [row] = await db
    .select({ id: event.id })
    .from(event)
    .where(and(eq(event.type, "ip_conflict"), gte(event.at, since), sql`${event.data}->>'ip' = ${ip}`))
    .limit(1);
  return row !== undefined;
}

/*===== Notes =====*/

export async function findConflictNotes({ db, ips }: { db: Database; ips: string[] }) {
  if (ips.length === 0) return [];
  return db
    .select({ ip: ipConflictNote.ip, note: ipConflictNote.note, notedAt: ipConflictNote.notedAt })
    .from(ipConflictNote)
    .where(inArray(ipConflictNote.ip, ips));
}

export async function upsertConflictNote({
  db,
  ip,
  note,
  userId,
}: {
  db: Database;
  ip: string;
  note: string;
  userId: string;
}) {
  const values = { ip, note, notedBy: userId, notedAt: new Date() };
  await db.insert(ipConflictNote).values(values).onConflictDoUpdate({ target: ipConflictNote.ip, set: values });
}

export async function deleteConflictNote({ db, ip }: { db: Database; ip: string }) {
  await db.delete(ipConflictNote).where(eq(ipConflictNote.ip, ip));
}
