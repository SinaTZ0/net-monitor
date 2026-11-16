import { timingSafeEqual } from "node:crypto";

import type { Database } from "#/db/client.server";
import { readCollectorStatus } from "#/orpc/collector/service";
import { readAllMapSnapshots } from "#/orpc/map/service";
import type { TvView } from "#/orpc/tv/contract";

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
/**
 * Every building's map, in the campus order, and the collector's status. A device waiting for setup (PLAN.md 3.10) isn't
 * watched yet, so the wall screen leaves it and its links out.
 */
export async function readTvView({ db }: { db: Database }): Promise<TvView> {
  const [snapshots, collector] = await Promise.all([readAllMapSnapshots({ db }), readCollectorStatus({ db })]);
  const buildings = snapshots.map((snapshot) => {
    const waiting = new Set(snapshot.devices.filter((entry) => entry.pending).map((entry) => entry.id));
    if (waiting.size === 0) return snapshot;
    return {
      ...snapshot,
      devices: snapshot.devices.filter((entry) => !waiting.has(entry.id)),
      links: snapshot.links.filter(
        (entry) => !waiting.has(entry.aDeviceId) && (entry.bDeviceId === null || !waiting.has(entry.bDeviceId)),
      ),
    };
  });
  return { buildings, collector };
}
