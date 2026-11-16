import { sql } from "drizzle-orm";

import { collectorHeartbeat } from "#/db/schema";
import type { Database } from "#/db/client.server";

/*===== Heartbeat =====*/
// The collector's "still here" (PLAN.md 3.1): one row, rewritten every few seconds. The app reads its age to show
// stale data as stale, and `collector.watchdog` records an event when it stops moving (`COLLECTOR_STALE_MS`).

/** Writes the heartbeat row: now, which release is running, and the latest counters. */
export async function writeHeartbeat({
  db,
  version,
  stats,
}: {
  db: Database;
  version: string;
  stats: Record<string, unknown>;
}): Promise<void> {
  await db
    .insert(collectorHeartbeat)
    .values({ id: 1, at: sql`now()`, version, stats })
    .onConflictDoUpdate({
      target: collectorHeartbeat.id,
      set: { at: sql`now()`, version, stats },
    });
}
