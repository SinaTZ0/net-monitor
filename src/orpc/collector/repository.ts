import { and, eq, gt } from "drizzle-orm";

import { collectorHeartbeat, event } from "#/db/schema";
import type { Database } from "#/db/client.server";
import { recordEvents } from "#/orpc/event/record.server";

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
  // Not the system's own doing in the `is_system` sense: nobody else would say the collector stopped, so it alerts.
  await db.transaction((tx) =>
    recordEvents({
      db: tx,
      events: [{ type: "collector_stale", data: { lastHeartbeatAt: lastHeartbeatAt.toISOString(), version } }],
    }),
  );
}
