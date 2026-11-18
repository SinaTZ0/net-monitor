import { and, desc, eq, inArray, notInArray, sql } from "drizzle-orm";

import { device, event } from "#/db/schema";
import type { Database } from "#/db/client.server";
import type { EventType } from "#/lib/network-constants";

/*===== Wall Screen Queries =====*/

/*------ Throughput ------*/
export type ThroughputRow = { linkId: number; measureSide: string; t: Date; inBps: number; outBps: number };

/**
 * The traffic on the core's own links (one end a core, the other not) in buckets of `bucketSeconds`: each link's
 * average per bucket, from the port it is measured on. A link between two cores is left out, because the traffic on
 * it is counted again on the far core's links, and so is everything behind an access switch, which its uplink to the
 * core already carries. Raw samples only (kept 7 days): the screen shows the last hour.
 */
export async function findCoreThroughput({
  db,
  from,
  to,
  bucketSeconds,
}: {
  db: Database;
  from: Date;
  to: Date;
  bucketSeconds: number;
}): Promise<ThroughputRow[]> {
  const result = await db.execute<{
    link_id: number;
    measure_side: string;
    t: string;
    in_bps: string;
    out_bps: string;
  }>(sql`
    select l.id as link_id, l.measure_side, date_bin(make_interval(secs => ${bucketSeconds}), s.ts,
        timestamptz '2000-01-01') as t,
      avg(s.in_bps) as in_bps, avg(s.out_bps) as out_bps
    from link l
    join device a on a.id = l.a_device_id
    join device b on b.id = l.b_device_id
    join lateral (
      -- After a reload a port's name can sit on two ifIndexes; the one discovery saw last is the port now.
      select id from interface
      where device_id = case when l.measure_side = 'a' then l.a_device_id else l.b_device_id end
        and if_name = case when l.measure_side = 'a' then l.a_port else l.b_port end
      order by last_seen_at desc limit 1
    ) i on true
    join traffic_sample s on s.interface_id = i.id
    where (a.kind = 'core') <> (b.kind = 'core')
      and s.ts >= ${from.toISOString()} and s.ts < ${to.toISOString()}
    group by l.id, l.measure_side, 3
  `);
  return result.rows.map((row) => ({
    linkId: row.link_id,
    measureSide: row.measure_side,
    t: new Date(row.t),
    inBps: Number(row.in_bps),
    outBps: Number(row.out_bps),
  }));
}

/*------ Events ------*/
/**
 * The latest events worth a glance from across the room, newest first: not the monitor's own logins, and not the
 * daily report. Only what the screen shows is read: the key in the link is read-only, and a wall screen in a hallway
 * needn't carry the addresses or commands the audit log keeps.
 */
export async function findRecentEvents({ db, limit, hidden }: { db: Database; limit: number; hidden: EventType[] }) {
  return db
    .select({
      id: event.id,
      at: event.at,
      type: event.type,
      deviceName: device.name,
      actorUser: event.actorUser,
    })
    .from(event)
    .leftJoin(device, eq(device.id, event.deviceId))
    .where(and(eq(event.isSystem, false), notInArray(event.type, hidden)))
    .orderBy(desc(event.id))
    .limit(limit);
}

/** When the last device went down or out of reach; null when none ever did. */
export async function findLastOutageAt({ db }: { db: Database }): Promise<Date | null> {
  const rows = await db
    .select({ at: event.at })
    .from(event)
    .where(inArray(event.type, ["device_down", "device_unreachable"]))
    .orderBy(desc(event.at))
    .limit(1);
  return rows[0]?.at ?? null;
}
