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
/** Every building's map, in the campus order, and the collector's status. */
export async function readTvView({ db }: { db: Database }): Promise<TvView> {
  const [buildings, collector] = await Promise.all([readAllMapSnapshots({ db }), readCollectorStatus({ db })]);
  return { buildings, collector };
}
