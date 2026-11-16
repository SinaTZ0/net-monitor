import { and, eq, gt } from "drizzle-orm";

import { collectorHeartbeat, event } from "#/db/schema";
import type { Database } from "#/db/client.server";

/*===== Heartbeat =====*/
/** The collector's heartbeat row, or null when it has never run against this database. */
export async function findHeartbeat({ db }: { db: Database }) {
  const [row] = await db
    .select({ at: collectorHeartbeat.at, version: collectorHeartbeat.version })
    .from(collectorHeartbeat)
    .limit(1);
  return row ?? null;
}

/*===== Stale Events =====*/
/** Whether a `collector_stale` event was recorded after `since`: the current outage already has one. */
export async function hasStaleEventSince({ db, since }: { db: Database; since: Date }): Promise<boolean> {
  const [row] = await db
    .select({ id: event.id })
    .from(event)
    .where(and(eq(event.type, "collector_stale"), gt(event.at, since)))
    .limit(1);
  return row !== undefined;
}

export async function insertStaleEvent({
  db,
  lastHeartbeatAt,
  version,
}: {
  db: Database;
  lastHeartbeatAt: Date;
  version: string;
}): Promise<void> {
  await db.insert(event).values({
    type: "collector_stale",
    data: { lastHeartbeatAt: lastHeartbeatAt.toISOString(), version },
    isSystem: true,
  });
}
