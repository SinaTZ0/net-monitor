import { timingSafeEqual } from "node:crypto";

import type { Database } from "#/db/client.server";
import { EVENT_TYPES } from "#/lib/network-constants";
import type { EventType, LinkSide } from "#/lib/network-constants";
import { linkDirections } from "#/lib/traffic";
import { readCollectorStatus } from "#/orpc/collector/service";
import { readAllMapSnapshots } from "#/orpc/map/service";
import type { Throughput, TvEvent, TvView } from "#/orpc/tv/contract";
import { findCoreThroughput, findLastOutageAt, findRecentEvents } from "#/orpc/tv/repository";

/*===== Token =====*/
/**
 * Whether `token` is the wall screen's key. An empty `expected` (no `TV_TOKEN`) accepts nothing: `/tv` is off. Compared
 * in constant time, so the answer's timing doesn't give the key away a character at a time.
 */
export function isTvToken({ token, expected }: { token: string; expected: string }): boolean {
  if (expected === "") return false;
  const given = Buffer.from(token);
  const wanted = Buffer.from(expected);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

/*===== View =====*/
/** Every building's map, in the campus order, the collector's status, the last hour's traffic and the latest events. */
export async function readTvView({ db, now = new Date() }: { db: Database; now?: Date }): Promise<TvView> {
  const [buildings, collector, throughput, events, lastOutageAt] = await Promise.all([
    readAllMapSnapshots({ db }),
    readCollectorStatus({ db }),
    readThroughput({ db, now }),
    readRecentEvents({ db }),
    findLastOutageAt({ db }),
  ]);
  return { buildings, collector, throughput, events, lastOutageAt };
}

/*===== Throughput =====*/
const THROUGHPUT_WINDOW_MS = 3600_000;
const THROUGHPUT_BUCKET_SECONDS = 60;

/**
 * The traffic through the cores over the last hour, a point a minute. The bucket still filling is left out: it holds
 * a sample or two, and would dip the line's end on every refresh.
 */
async function readThroughput({ db, now }: { db: Database; now: Date }): Promise<Throughput> {
  const bucketMs = THROUGHPUT_BUCKET_SECONDS * 1000;
  const to = new Date(Math.floor(now.getTime() / bucketMs) * bucketMs);
  const rows = await findCoreThroughput({
    db,
    from: new Date(to.getTime() - THROUGHPUT_WINDOW_MS),
    to,
    bucketSeconds: THROUGHPUT_BUCKET_SECONDS,
  });
  return { bucketSeconds: THROUGHPUT_BUCKET_SECONDS, points: sumThroughput(rows) };
}

/** Each bucket's links added up, turned into down and up by the end each link is measured on; oldest first. */
function sumThroughput(rows: Awaited<ReturnType<typeof findCoreThroughput>>): Throughput["points"] {
  const buckets = new Map<number, { t: Date; down: number; up: number }>();
  for (const row of rows) {
    const { downBps, upBps } = linkDirections({
      measureSide: row.measureSide as LinkSide,
      inBps: row.inBps,
      outBps: row.outBps,
    });
    const point = buckets.get(row.t.getTime()) ?? { t: row.t, down: 0, up: 0 };
    point.down += downBps;
    point.up += upBps;
    buckets.set(row.t.getTime(), point);
  }
  return [...buckets.values()]
    .toSorted((a, b) => a.t.getTime() - b.t.getTime())
    .map((point) => ({ t: point.t, down: Math.round(point.down), up: Math.round(point.up) }));
}

/*===== Events =====*/
const TV_EVENT_COUNT = 8;
/** Not news on a wall: the nightly summary, and an admin's edits in the app. */
const TV_HIDDEN_EVENTS: EventType[] = ["daily_report", "device_edited"];

async function readRecentEvents({ db }: { db: Database }): Promise<TvEvent[]> {
  const rows = await findRecentEvents({ db, limit: TV_EVENT_COUNT, hidden: TV_HIDDEN_EVENTS });
  // A type a later version stopped writing would fail the output schema; such a row is left out instead.
  return rows.flatMap((row) =>
    EVENT_TYPES.includes(row.type as EventType)
      ? [
          {
            id: row.id,
            at: row.at,
            type: row.type as EventType,
            deviceName: row.deviceName,
            actorUser: row.actorUser,
          },
        ]
      : [],
  );
}
