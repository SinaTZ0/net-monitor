import type { Database } from "#/db/client.server";
import type { LinkSide } from "#/lib/network-constants";
import { linkDirections } from "#/lib/traffic";
import type { TrafficRange } from "#/lib/traffic";
import type { LinkSeries, PortSeries } from "#/orpc/traffic/contract";
import {
  findInterfaceSeries,
  findInterfaceSpeed,
  findLatestLinkTraffic,
  findMeasuredLink,
  rollupTraffic,
} from "#/orpc/traffic/repository";

/*===== Ranges =====*/
/**
 * How each range is read: up to a day from the raw samples (kept 7 days), beyond from the 5-minute rollup (PLAN.md 3.7).
 * Buckets keep every chart at a few hundred points.
 */
const RANGES: Record<TrafficRange, { seconds: number; bucketSeconds: number; source: "raw" | "rollup" }> = {
  "1h": { seconds: 3600, bucketSeconds: 30, source: "raw" },
  "24h": { seconds: 86_400, bucketSeconds: 300, source: "raw" },
  "7d": { seconds: 7 * 86_400, bucketSeconds: 1800, source: "rollup" },
  "30d": { seconds: 30 * 86_400, bucketSeconds: 7200, source: "rollup" },
};

function rangeWindow({ range, now }: { range: TrafficRange; now: Date }) {
  const plan = RANGES[range];
  return { ...plan, from: new Date(now.getTime() - plan.seconds * 1000), to: now };
}

/*===== Link Series =====*/
/** A link's traffic over `range`, turned into down and up by the end it is measured on. */
export async function readLinkSeries({
  db,
  linkId,
  range,
  now = new Date(),
}: {
  db: Database;
  linkId: number;
  range: TrafficRange;
  now?: Date;
}): Promise<{ kind: "success"; series: LinkSeries } | { kind: "not-found" }> {
  const measured = await findMeasuredLink({ db, linkId });
  if (!measured) return { kind: "not-found" };
  const window = rangeWindow({ range, now });
  const speedMbps = measured.speedOverrideMbps ?? measured.speedMbps;
  if (measured.interfaceId === null) {
    return { kind: "success", series: { speedMbps, bucketSeconds: window.bucketSeconds, points: [] } };
  }

  const rows = await findInterfaceSeries({ db, interfaceId: measured.interfaceId, ...window });
  const side = measured.measureSide as LinkSide;
  const points = rows.map((row) => {
    const avg = linkDirections({ measureSide: side, inBps: row.inAvg, outBps: row.outAvg });
    const max = linkDirections({ measureSide: side, inBps: row.inMax, outBps: row.outMax });
    return { t: row.t, down: avg.downBps, up: avg.upBps, downMax: max.downBps, upMax: max.upBps };
  });
  return { kind: "success", series: { speedMbps, bucketSeconds: window.bucketSeconds, points } };
}

/*===== Port Series =====*/
export async function readPortSeries({
  db,
  interfaceId,
  range,
  now = new Date(),
}: {
  db: Database;
  interfaceId: number;
  range: TrafficRange;
  now?: Date;
}): Promise<{ kind: "success"; series: PortSeries } | { kind: "not-found" }> {
  const port = await findInterfaceSpeed({ db, interfaceId });
  if (!port) return { kind: "not-found" };
  const window = rangeWindow({ range, now });
  const rows = await findInterfaceSeries({ db, interfaceId, ...window });
  return {
    kind: "success",
    series: {
      speedMbps: port.speedMbps,
      bucketSeconds: window.bucketSeconds,
      points: rows.map((row) => ({ t: row.t, in: row.inAvg, out: row.outAvg, inMax: row.inMax, outMax: row.outMax })),
    },
  };
}

/*===== Latest per Link =====*/
export type LinkTraffic = { downBps: number; upBps: number; speedMbps: number | null; at: Date };

/** Each link's traffic now, by link id: the map's edges. Links without a fresh sample are missing. */
export async function readLatestLinkTraffic({
  db,
  linkIds,
}: {
  db: Database;
  linkIds: number[];
}): Promise<Map<number, LinkTraffic>> {
  const rows = await findLatestLinkTraffic({ db, linkIds });
  return new Map(
    rows.map((row) => [
      row.linkId,
      {
        ...linkDirections({ measureSide: row.measureSide as LinkSide, inBps: row.inBps, outBps: row.outBps }),
        speedMbps: row.speedOverrideMbps ?? row.speedMbps,
        at: row.ts,
      },
    ]),
  );
}

/*===== Rollup =====*/
const BUCKET_MS = 5 * 60_000;
/** Buckets recomputed on every run: a sample that arrived late, or a run that was missed, is caught up. */
const ROLLUP_LOOKBACK_BUCKETS = 3;

/** Rolls the last finished 5-minute buckets of raw samples up into `traffic_5m` (the `traffic.rollup` job). */
export async function rollupRecentTraffic({ db, now = new Date() }: { db: Database; now?: Date }): Promise<number> {
  const to = new Date(Math.floor(now.getTime() / BUCKET_MS) * BUCKET_MS);
  const from = new Date(to.getTime() - ROLLUP_LOOKBACK_BUCKETS * BUCKET_MS);
  return rollupTraffic({ db, from, to });
}
