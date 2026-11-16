import { and, asc, eq, gte, inArray, lt, sql } from "drizzle-orm";

import type { Database } from "#/db/client.server";
import { building, device, event } from "#/db/schema";

/*===== Availability Facts =====*/
const STATE_TYPES = ["device_down", "device_up"];

export async function findWatchedDevices({ db }: { db: Database }) {
  return (
    db
      .select({
        id: device.id,
        name: device.name,
        kind: device.kind,
        buildingName: building.name,
        createdAt: device.createdAt,
      })
      .from(device)
      .innerJoin(building, eq(building.id, device.buildingId))
      // A device waiting for setup isn't watched yet, so it has no availability to show.
      .where(eq(device.pending, false))
      .orderBy(building.sort, building.id, device.name)
  );
}

/** Each device's last down or up before `start`: the state it entered the range in. */
export async function findStatesBefore({ db, start }: { db: Database; start: Date }) {
  const rows = await db.execute<{ device_id: number; type: string }>(sql`
    select distinct on (device_id) device_id, type from event
    where type in ('device_down', 'device_up') and device_id is not null and at < ${start.toISOString()}
    order by device_id, at desc, id desc
  `);
  return rows.rows.map((row) => ({ deviceId: row.device_id, type: row.type }));
}

/** The downs and ups inside [start, end), oldest first. */
export async function findStateChanges({ db, start, end }: { db: Database; start: Date; end: Date }) {
  const rows = await db
    .select({ deviceId: event.deviceId, type: event.type, at: event.at })
    .from(event)
    .where(and(inArray(event.type, STATE_TYPES), gte(event.at, start), lt(event.at, end)))
    .orderBy(asc(event.at), asc(event.id));
  return rows.flatMap((row) => (row.deviceId === null ? [] : [{ ...row, deviceId: row.deviceId }]));
}
