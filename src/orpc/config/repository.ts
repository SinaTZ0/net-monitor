import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, lt, lte, max, or, sql } from "drizzle-orm";

import type { Database } from "#/db/client.server";
import { building, configFetch, configVersion, device, event } from "#/db/schema";

/*===== Devices =====*/
export async function findFetchTarget({ db, deviceId }: { db: Database; deviceId: number }) {
  const [row] = await db
    .select({ id: device.id, name: device.name, mgmtIp: device.mgmtIp, sshEnabled: device.sshEnabled })
    .from(device)
    .where(eq(device.id, deviceId));
  return row;
}

/** The devices the nightly fetch reads. */
export async function findSshDeviceIds({ db }: { db: Database }): Promise<number[]> {
  const rows = await db.select({ id: device.id }).from(device).where(eq(device.sshEnabled, true)).orderBy(device.id);
  return rows.map((row) => row.id);
}

/** Those of `deviceIds` the archive reads, by ID. */
export async function findSshDeviceIdsAmong({ db, deviceIds }: { db: Database; deviceIds: number[] }) {
  const rows = await db
    .select({ id: device.id })
    .from(device)
    .where(and(eq(device.sshEnabled, true), inArray(device.id, deviceIds)))
    .orderBy(device.id);
  return rows.map((row) => row.id);
}

/** Every device the archive reads or has read, with its latest version and last attempt (`/configs`). */
export async function findArchiveDevices({ db }: { db: Database }) {
  const versions = db
    .select({
      deviceId: configVersion.deviceId,
      count: count().as("count"),
      lastFetchedAt: max(configVersion.fetchedAt).as("last_fetched_at"),
    })
    .from(configVersion)
    .groupBy(configVersion.deviceId)
    .as("versions");
  return db
    .select({
      id: device.id,
      name: device.name,
      mgmtIp: device.mgmtIp,
      buildingName: building.name,
      sshEnabled: device.sshEnabled,
      versionCount: versions.count,
      lastChangeAt: versions.lastFetchedAt,
      attemptedAt: configFetch.attemptedAt,
      succeededAt: configFetch.succeededAt,
      error: configFetch.error,
      unsaved: configFetch.unsaved,
      hostKeyChanged: sql<boolean>`${configFetch.offeredHostKey} is not null`,
    })
    .from(device)
    .innerJoin(building, eq(building.id, device.buildingId))
    .leftJoin(versions, eq(versions.deviceId, device.id))
    .leftJoin(configFetch, eq(configFetch.deviceId, device.id))
    .where(or(eq(device.sshEnabled, true), gt(versions.count, 0)))
    .orderBy(building.sort, building.id, device.name);
}

/*===== Storing a Fetch =====*/
/**
 * Holds the device's archive lock until the transaction ends, so two fetches of one device (the job and an admin's
 * button) compare and store one after the other: each sees what the other stored.
 */
export async function lockDeviceArchive({ db, deviceId }: { db: Database; deviceId: number }): Promise<void> {
  await db.execute(sql`select pg_advisory_xact_lock(hashtext('config_archive'), ${deviceId})`);
}

export async function findLatestVersion({ db, deviceId }: { db: Database; deviceId: number }) {
  const [row] = await db
    .select({
      id: configVersion.id,
      fetchedAt: configVersion.fetchedAt,
      sha256: configVersion.sha256,
      content: configVersion.content,
    })
    .from(configVersion)
    .where(eq(configVersion.deviceId, deviceId))
    .orderBy(desc(configVersion.fetchedAt), desc(configVersion.id))
    .limit(1);
  return row;
}

/** The latest configuration-change event on the device after `since` (all of them when `since` is null). */
export async function findLatestChangeEvent({
  db,
  deviceId,
  since,
}: {
  db: Database;
  deviceId: number;
  since: Date | null;
}) {
  const [row] = await db
    .select({ id: event.id })
    .from(event)
    .where(and(eq(event.deviceId, deviceId), eq(event.type, "config_changed"), since ? gt(event.at, since) : undefined))
    .orderBy(desc(event.at), desc(event.id))
    .limit(1);
  return row?.id ?? null;
}

export async function insertVersion({ db, values }: { db: Database; values: typeof configVersion.$inferInsert }) {
  const [row] = await db.insert(configVersion).values(values).returning({ id: configVersion.id });
  return row.id;
}

/** A fetch that read the switch: its key is pinned (the same one, once pinned) and its startup-config kept. */
export async function saveFetchSuccess({
  db,
  deviceId,
  at,
  hostKey,
  startup,
  unsaved,
}: {
  db: Database;
  deviceId: number;
  at: Date;
  hostKey: string;
  startup: string | null;
  unsaved: boolean | null;
}): Promise<void> {
  const values = { attemptedAt: at, succeededAt: at, error: null, hostKey, offeredHostKey: null, startup, unsaved };
  await db
    .insert(configFetch)
    .values({ deviceId, ...values })
    .onConflictDoUpdate({ target: configFetch.deviceId, set: values });
}

/** A fetch that failed. `offeredHostKey`: the key it refused; left as it was when not given. */
export async function saveFetchFailure({
  db,
  deviceId,
  at,
  error,
  offeredHostKey,
}: {
  db: Database;
  deviceId: number;
  at: Date;
  error: string;
  offeredHostKey?: string;
}): Promise<void> {
  const values = { attemptedAt: at, error, ...(offeredHostKey ? { offeredHostKey } : {}) };
  await db
    .insert(configFetch)
    .values({ deviceId, ...values })
    .onConflictDoUpdate({ target: configFetch.deviceId, set: values });
}

/**
 * Pins the key the switch offered instead of the pinned one, so the next fetch takes it.
 *
 * @returns Whether there was one to trust.
 */
export async function trustOfferedHostKey({ db, deviceId }: { db: Database; deviceId: number }): Promise<boolean> {
  const rows = await db
    .update(configFetch)
    .set({ hostKey: configFetch.offeredHostKey, offeredHostKey: null })
    .where(and(eq(configFetch.deviceId, deviceId), isNotNull(configFetch.offeredHostKey)))
    .returning({ deviceId: configFetch.deviceId });
  return rows.length > 0;
}

/*===== Reading the Archive =====*/
export async function findFetchStatus({ db, deviceId }: { db: Database; deviceId: number }) {
  const [row] = await db.select().from(configFetch).where(eq(configFetch.deviceId, deviceId));
  return row;
}

/** The device's versions, newest first, without their text. */
export async function findVersionList({ db, deviceId, limit }: { db: Database; deviceId: number; limit: number }) {
  return db
    .select({
      id: configVersion.id,
      fetchedAt: configVersion.fetchedAt,
      trigger: configVersion.trigger,
      sha256: configVersion.sha256,
      linesAdded: configVersion.linesAdded,
      linesRemoved: configVersion.linesRemoved,
    })
    .from(configVersion)
    .where(eq(configVersion.deviceId, deviceId))
    .orderBy(desc(configVersion.fetchedAt), desc(configVersion.id))
    .limit(limit);
}

/** The configuration changes recorded on the device between two moments (inclusive), oldest first. */
export async function findChangeEvents({
  db,
  deviceId,
  from,
  to,
}: {
  db: Database;
  deviceId: number;
  from: Date | null;
  to: Date;
}) {
  return db
    .select({
      id: event.id,
      at: event.at,
      actorUser: event.actorUser,
      actorIp: event.actorIp,
      data: event.data,
    })
    .from(event)
    .where(
      and(
        eq(event.deviceId, deviceId),
        eq(event.type, "config_changed"),
        from ? gte(event.at, from) : undefined,
        lte(event.at, to),
      ),
    )
    .orderBy(asc(event.at), asc(event.id));
}

export async function findVersion({ db, versionId }: { db: Database; versionId: number }) {
  const [row] = await db
    .select({
      id: configVersion.id,
      deviceId: configVersion.deviceId,
      deviceName: device.name,
      fetchedAt: configVersion.fetchedAt,
      content: configVersion.content,
    })
    .from(configVersion)
    .innerJoin(device, eq(device.id, configVersion.deviceId))
    .where(eq(configVersion.id, versionId));
  return row;
}

/** The version fetched just before the given one on the same device. */
export async function findPreviousVersion({
  db,
  deviceId,
  before,
}: {
  db: Database;
  deviceId: number;
  before: { id: number; fetchedAt: Date };
}) {
  const [row] = await db
    .select({ id: configVersion.id })
    .from(configVersion)
    .where(
      and(
        eq(configVersion.deviceId, deviceId),
        or(
          lt(configVersion.fetchedAt, before.fetchedAt),
          and(eq(configVersion.fetchedAt, before.fetchedAt), lt(configVersion.id, before.id)),
        ),
      ),
    )
    .orderBy(desc(configVersion.fetchedAt), desc(configVersion.id))
    .limit(1);
  return row?.id ?? null;
}

/** The first version fetched at or after an event: the one that holds that change. */
export async function findVersionAfterEvent({
  db,
  deviceId,
  eventId,
}: {
  db: Database;
  deviceId: number;
  eventId: number;
}) {
  const [found] = await db.select({ at: event.at }).from(event).where(eq(event.id, eventId));
  if (!found) return null;
  const [row] = await db
    .select({ id: configVersion.id })
    .from(configVersion)
    .where(and(eq(configVersion.deviceId, deviceId), gte(configVersion.fetchedAt, found.at)))
    .orderBy(asc(configVersion.fetchedAt), asc(configVersion.id))
    .limit(1);
  return row?.id ?? null;
}
