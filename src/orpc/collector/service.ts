import type { Database } from "#/db/client.server";
import { COLLECTOR_STALE_MS } from "#/lib/network-constants";
import type { CollectorStatus } from "#/orpc/collector/contract";
import { findHeartbeat, hasStaleEventSince, insertStaleEvent } from "#/orpc/collector/repository";

/*===== Status =====*/
export async function readCollectorStatus({
  db,
  now = new Date(),
}: {
  db: Database;
  now?: Date;
}): Promise<CollectorStatus> {
  const heartbeat = await findHeartbeat({ db });
  if (!heartbeat) return { lastHeartbeatAt: null, stale: true };
  return { lastHeartbeatAt: heartbeat.at, stale: now.getTime() - heartbeat.at.getTime() > COLLECTOR_STALE_MS };
}

/*===== Watchdog =====*/
/**
 * Records a `collector_stale` event when the heartbeat has stopped, once per outage: an outage is told apart from the
 * last one by its heartbeat, so the event is written only if none was written since that heartbeat. A database the
 * collector never ran against (no heartbeat row) records nothing: a new install isn't an outage.
 *
 * @returns Whether an event was recorded.
 */
export async function recordStaleCollector({ db, now = new Date() }: { db: Database; now?: Date }): Promise<boolean> {
  const heartbeat = await findHeartbeat({ db });
  if (!heartbeat || now.getTime() - heartbeat.at.getTime() <= COLLECTOR_STALE_MS) return false;
  if (await hasStaleEventSince({ db, since: heartbeat.at })) return false;
  await insertStaleEvent({ db, lastHeartbeatAt: heartbeat.at, version: heartbeat.version });
  return true;
}
