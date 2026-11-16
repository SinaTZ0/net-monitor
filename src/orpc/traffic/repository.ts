import { sql } from "drizzle-orm";

import type { Database } from "#/db/client.server";

/*===== Traffic Queries =====*/
// Raw SQL where the work is Postgres's: picking each link's measured port and its latest sample (`lateral`), and
// grouping samples into time buckets (`date_bin`). Times are bound as ISO strings, which Postgres casts.

/** A link's latest rates no older than this are shown; older ones mean the poller lost it. Three fast polls. */
export const FRESH_SAMPLE_SECONDS = 90;

/*===== Latest per Link =====*/
export type LinkTrafficRow = {
  linkId: number;
  measureSide: string;
  speedOverrideMbps: number | null;
  speedMbps: number | null;
  ts: Date;
  inBps: number;
  outBps: number;
};

/**
 * Each link's latest sample, from the port on its `measure_side` (a port-channel's own port for a bundle). Links
 * without a fresh sample (no SNMP on that end, the switch down, the poller stopped) are left out.
 */
export async function findLatestLinkTraffic({
  db,
  linkIds,
}: {
  db: Database;
  linkIds: number[];
}): Promise<LinkTrafficRow[]> {
  if (linkIds.length === 0) return [];
  const result = await db.execute<{
    link_id: number;
    measure_side: string;
    speed_override_mbps: number | null;
    speed_mbps: number | null;
    ts: string;
    in_bps: string;
    out_bps: string;
  }>(sql`
    select l.id as link_id, l.measure_side, l.speed_override_mbps, i.speed_mbps, s.ts, s.in_bps, s.out_bps
    from link l
    join lateral (
      -- After a reload a port's name can sit on two ifIndexes; the one discovery saw last is the port now.
      select id, speed_mbps from interface
      where device_id = case when l.measure_side = 'a' then l.a_device_id else l.b_device_id end
        and if_name = case when l.measure_side = 'a' then l.a_port else l.b_port end
      order by last_seen_at desc limit 1
    ) i on true
    join lateral (
      select ts, in_bps, out_bps from traffic_sample
      where interface_id = i.id and ts > now() - make_interval(secs => ${FRESH_SAMPLE_SECONDS})
      order by ts desc limit 1
    ) s on true
    where l.id in (${sql.join(
      linkIds.map((id) => sql`${id}`),
      sql`, `,
    )})
  `);
  return result.rows.map((row) => ({
    linkId: row.link_id,
    measureSide: row.measure_side,
    speedOverrideMbps: row.speed_override_mbps,
    speedMbps: row.speed_mbps,
    ts: new Date(row.ts),
    inBps: Number(row.in_bps),
    outBps: Number(row.out_bps),
  }));
}

/*===== Series =====*/
export type SeriesRow = { t: Date; inAvg: number; inMax: number; outAvg: number; outMax: number };

/**
 * One interface's rates between two moments, in buckets of `bucketSeconds`: from the raw samples (kept 7 days), or
 * from the 5-minute rollup for older or longer ranges. Average and peak per bucket.
 */
export async function findInterfaceSeries({
  db,
  interfaceId,
  from,
  to,
  bucketSeconds,
  source,
}: {
  db: Database;
  interfaceId: number;
  from: Date;
  to: Date;
  bucketSeconds: number;
  source: "raw" | "rollup";
}): Promise<SeriesRow[]> {
  const bucket = sql`make_interval(secs => ${bucketSeconds})`;
  const query =
    source === "raw"
      ? sql`
          select date_bin(${bucket}, ts, timestamptz '2000-01-01') as t,
            avg(in_bps) as in_avg, max(in_bps) as in_max, avg(out_bps) as out_avg, max(out_bps) as out_max
          from traffic_sample
          where interface_id = ${interfaceId} and ts >= ${from.toISOString()} and ts < ${to.toISOString()}
          group by 1 order by 1`
      : sql`
          select date_bin(${bucket}, bucket, timestamptz '2000-01-01') as t,
            avg(in_avg) as in_avg, max(in_max) as in_max, avg(out_avg) as out_avg, max(out_max) as out_max
          from traffic_5m
          where interface_id = ${interfaceId} and bucket >= ${from.toISOString()} and bucket < ${to.toISOString()}
          group by 1 order by 1`;
  const result = await db.execute<{ t: string; in_avg: string; in_max: string; out_avg: string; out_max: string }>(
    query,
  );
  return result.rows.map((row) => ({
    t: new Date(row.t),
    inAvg: Math.round(Number(row.in_avg)),
    inMax: Number(row.in_max),
    outAvg: Math.round(Number(row.out_avg)),
    outMax: Number(row.out_max),
  }));
}

/**
 * A link with the interface it is measured on (null while discovery hasn't seen that port): what its chart reads.
 * Null when there is no such link.
 */
export async function findMeasuredLink({ db, linkId }: { db: Database; linkId: number }) {
  const result = await db.execute<{
    measure_side: string;
    speed_override_mbps: number | null;
    interface_id: number | null;
    speed_mbps: number | null;
  }>(sql`
    select l.measure_side, l.speed_override_mbps, i.id as interface_id, i.speed_mbps
    from link l
    left join lateral (
      select id, speed_mbps from interface
      where device_id = case when l.measure_side = 'a' then l.a_device_id else l.b_device_id end
        and if_name = case when l.measure_side = 'a' then l.a_port else l.b_port end
      order by last_seen_at desc limit 1
    ) i on true
    where l.id = ${linkId}
  `);
  const row = result.rows[0];
  if (!row) return null;
  return {
    measureSide: row.measure_side,
    speedOverrideMbps: row.speed_override_mbps,
    interfaceId: row.interface_id,
    speedMbps: row.speed_mbps,
  };
}

export async function findInterfaceSpeed({ db, interfaceId }: { db: Database; interfaceId: number }) {
  const result = await db.execute<{ speed_mbps: number | null }>(
    sql`select speed_mbps from interface where id = ${interfaceId}`,
  );
  const row = result.rows[0];
  return row ? { speedMbps: row.speed_mbps } : null;
}

/*===== Rollup =====*/
/**
 * Writes the 5-minute averages and peaks of the raw samples in [from, to) into `traffic_5m`. Recomputes buckets that
 * are already there, so running it twice, or over a bucket that got a late sample, gives the same rows.
 *
 * @returns How many buckets were written.
 */
export async function rollupTraffic({ db, from, to }: { db: Database; from: Date; to: Date }): Promise<number> {
  const result = await db.execute(sql`
    insert into traffic_5m (interface_id, bucket, in_avg, in_max, out_avg, out_max)
    select interface_id, date_bin(interval '5 minutes', ts, timestamptz '2000-01-01'),
      round(avg(in_bps)), max(in_bps), round(avg(out_bps)), max(out_bps)
    from traffic_sample
    where ts >= ${from.toISOString()} and ts < ${to.toISOString()}
    group by 1, 2
    on conflict (interface_id, bucket) do update set
      in_avg = excluded.in_avg, in_max = excluded.in_max, out_avg = excluded.out_avg, out_max = excluded.out_max
  `);
  return result.rowCount ?? 0;
}
