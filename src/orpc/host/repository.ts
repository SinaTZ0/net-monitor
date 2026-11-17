import { and, asc, desc, eq, gte, inArray, max, sql } from "drizzle-orm";

import type { Database } from "#/db/client.server";
import {
  arpChange,
  arpEntry,
  arpRead,
  area,
  building,
  device,
  macRead,
  macSeen,
  networkInterface,
  wallJack,
} from "#/db/schema";
import type { ArpEntry } from "#/orpc/host/arp-table";

/*===== Where MACs Were Seen =====*/

/** Rows per insert: a 48-port switch with a hub or two stays well under it. */
const CHUNK = 1000;

/**
 * Records one switch read's access-port MACs: a new sighting starts a row, one seen before renews its `last_seen_at`.
 * The same (port, VLAN, MAC) twice in `entries` is written once: Postgres refuses to update a row twice in a statement.
 */
export async function saveMacSightings({
  db,
  deviceId,
  entries,
  at,
}: {
  db: Database;
  deviceId: number;
  entries: { port: string; vlan: number; mac: string }[];
  at: Date;
}) {
  const unique = [...new Map(entries.map((entry) => [`${entry.port} ${entry.vlan} ${entry.mac}`, entry])).values()];
  for (let start = 0; start < unique.length; start += CHUNK) {
    await db
      .insert(macSeen)
      .values(
        unique.slice(start, start + CHUNK).map((entry) => ({ deviceId, ...entry, firstSeenAt: at, lastSeenAt: at })),
      )
      .onConflictDoUpdate({
        target: [macSeen.deviceId, macSeen.port, macSeen.vlan, macSeen.mac],
        set: { lastSeenAt: at },
      });
  }
}

/**
 * The MACs seen since `since` (on an access port, or in a core's ARP table as a host's) whose hex digits contain
 * `digits`, the ones ending with them first (a sticker prints the last digits), then the most recently seen; at most
 * `limit`.
 */
export async function findMacsLike({
  db,
  digits,
  since,
  limit,
}: {
  db: Database;
  digits: string;
  since: Date;
  limit: number;
}): Promise<string[]> {
  // `digits` is hex only (`parseHostQuery`), so it needs no escaping inside the pattern.
  const contains = `%${digits}%`;
  const endsWith = `%${digits}`;
  const result = await db.execute<{ mac: string }>(sql`
    select mac from (
      select ${macSeen.mac} as mac, ${macSeen.lastSeenAt} as seen from ${macSeen}
        where ${macSeen.lastSeenAt} >= ${since.toISOString()} and replace(${macSeen.mac}, '.', '') like ${contains}
      union all
      select ${arpEntry.mac}, ${arpEntry.lastSeenAt} from ${arpEntry}
        where ${arpEntry.lastSeenAt} >= ${since.toISOString()} and not ${arpEntry.own}
          and replace(${arpEntry.mac}, '.', '') like ${contains}
    ) found
    group by mac
    order by bool_or(replace(mac, '.', '') like ${endsWith}) desc, max(seen) desc, mac
    limit ${limit}`);
  return result.rows.map((row) => row.mac);
}

/** Every sighting of these MACs since `since`, with the switch, its place, the port's description and jack name. */
export async function findSightings({ db, macs, since }: { db: Database; macs: string[]; since: Date }) {
  if (macs.length === 0) return [];
  return db
    .select({
      mac: macSeen.mac,
      deviceId: macSeen.deviceId,
      deviceName: device.name,
      buildingId: device.buildingId,
      buildingName: building.name,
      areaName: area.name,
      port: macSeen.port,
      vlan: macSeen.vlan,
      firstSeenAt: macSeen.firstSeenAt,
      lastSeenAt: macSeen.lastSeenAt,
      description: networkInterface.ifAlias,
      jack: wallJack.label,
      readAt: macRead.readAt,
      queuedAt: macRead.queuedAt,
      attemptedAt: macRead.attemptedAt,
    })
    .from(macSeen)
    .innerJoin(device, eq(device.id, macSeen.deviceId))
    .leftJoin(building, eq(building.id, device.buildingId))
    .leftJoin(area, eq(area.id, device.areaId))
    .leftJoin(
      networkInterface,
      and(eq(networkInterface.deviceId, macSeen.deviceId), eq(networkInterface.ifName, macSeen.port)),
    )
    .leftJoin(wallJack, and(eq(wallJack.deviceId, macSeen.deviceId), eq(wallJack.port, macSeen.port)))
    .leftJoin(macRead, eq(macRead.deviceId, macSeen.deviceId))
    .where(and(inArray(macSeen.mac, macs), gte(macSeen.lastSeenAt, since)))
    .orderBy(desc(macSeen.lastSeenAt));
}

/** The last MAC-table read that worked, of any switch; null if none did yet. */
export async function findLastMacRead({ db }: { db: Database }) {
  const [row] = await db.select({ at: max(macRead.readAt) }).from(macRead);
  return row?.at ?? null;
}

/*===== ARP =====*/

/** The devices whose ARP table is read: cores whose SSH the monitor uses. */
export async function findArpCoreIds({ db }: { db: Database }) {
  const rows = await db
    .select({ id: device.id })
    .from(device)
    .where(and(eq(device.kind, "core"), eq(device.sshEnabled, true)))
    .orderBy(device.id);
  return rows.map((row) => row.id);
}

/** A core by ID, with what a read needs; undefined for another kind of device or none. */
export async function findArpCore({ db, deviceId }: { db: Database; deviceId: number }) {
  const [row] = await db
    .select({ id: device.id, mgmtIp: device.mgmtIp, sshEnabled: device.sshEnabled })
    .from(device)
    .where(and(eq(device.id, deviceId), eq(device.kind, "core")));
  return row;
}

/** The read cores with their last ARP read, for the page's "not read yet" and "reading". */
export async function findArpReads({ db }: { db: Database }) {
  return db
    .select({
      id: device.id,
      queuedAt: arpRead.queuedAt,
      attemptedAt: arpRead.attemptedAt,
      readAt: arpRead.readAt,
      error: arpRead.error,
    })
    .from(device)
    .leftJoin(arpRead, eq(arpRead.deviceId, device.id))
    .where(and(eq(device.kind, "core"), eq(device.sshEnabled, true)));
}

/** Each IP's MAC as this core last listed it. */
export async function findLatestArp({ db, deviceId }: { db: Database; deviceId: number }) {
  return db
    .selectDistinctOn([arpEntry.ip], { ip: arpEntry.ip, mac: arpEntry.mac, lastSeenAt: arpEntry.lastSeenAt })
    .from(arpEntry)
    .where(eq(arpEntry.deviceId, deviceId))
    .orderBy(asc(arpEntry.ip), desc(arpEntry.lastSeenAt));
}

/** Records a read's entries: a new (IP, MAC) starts a row, one seen before is renewed. */
export async function saveArpEntries({
  db,
  deviceId,
  entries,
  at,
}: {
  db: Database;
  deviceId: number;
  entries: ArpEntry[];
  at: Date;
}) {
  for (let start = 0; start < entries.length; start += CHUNK) {
    await db
      .insert(arpEntry)
      .values(
        entries.slice(start, start + CHUNK).map((entry) => ({ deviceId, ...entry, firstSeenAt: at, lastSeenAt: at })),
      )
      .onConflictDoUpdate({
        target: [arpEntry.deviceId, arpEntry.ip, arpEntry.mac],
        set: {
          lastSeenAt: at,
          interface: sql`excluded.interface`,
          vlan: sql`excluded.vlan`,
          own: sql`excluded.own`,
        },
      });
  }
}

export async function saveArpChanges({
  db,
  changes,
}: {
  db: Database;
  changes: { deviceId: number; ip: string; fromMac: string; toMac: string; fromSeenAt: Date; at: Date }[];
}) {
  if (changes.length === 0) return;
  await db.insert(arpChange).values(changes);
}

/** Records a read's outcome; `error` null for one that worked. */
export async function saveArpRead({
  db,
  deviceId,
  at,
  entries,
  error,
}: {
  db: Database;
  deviceId: number;
  at: Date;
  entries: number | null;
  error: string | null;
}) {
  const values = { deviceId, attemptedAt: at, error, ...(error === null ? { readAt: at, entries } : {}) };
  await db.insert(arpRead).values(values).onConflictDoUpdate({ target: arpRead.deviceId, set: values });
}

/** Marks reads as asked for, so the page shows them running until each is attempted. */
export async function markArpReadsQueued({ db, deviceIds, at }: { db: Database; deviceIds: number[]; at: Date }) {
  if (deviceIds.length === 0) return;
  await db
    .insert(arpRead)
    .values(deviceIds.map((deviceId) => ({ deviceId, queuedAt: at })))
    .onConflictDoUpdate({ target: arpRead.deviceId, set: { queuedAt: at } });
}

/** The MACs an IP had since `since`, in any core's table, the latest first. */
export async function findArpByIp({ db, ip, since }: { db: Database; ip: string; since: Date }) {
  return db
    .select({
      mac: arpEntry.mac,
      own: arpEntry.own,
      firstSeenAt: arpEntry.firstSeenAt,
      lastSeenAt: arpEntry.lastSeenAt,
    })
    .from(arpEntry)
    .where(and(eq(arpEntry.ip, ip), gte(arpEntry.lastSeenAt, since)))
    .orderBy(desc(arpEntry.lastSeenAt));
}

/** The IPs these MACs had since `since`, the latest first. */
export async function findArpByMacs({ db, macs, since }: { db: Database; macs: string[]; since: Date }) {
  if (macs.length === 0) return [];
  return db
    .select({ mac: arpEntry.mac, ip: arpEntry.ip, own: arpEntry.own, lastSeenAt: arpEntry.lastSeenAt })
    .from(arpEntry)
    .where(and(inArray(arpEntry.mac, macs), gte(arpEntry.lastSeenAt, since)))
    .orderBy(desc(arpEntry.lastSeenAt));
}
