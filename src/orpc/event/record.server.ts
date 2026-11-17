import { event } from "#/db/schema";
import type { Database } from "#/db/client.server";
import type { EventType } from "#/lib/network-constants";
import { CONFIG_FETCH_DELAY_SECONDS, enqueueConfigFetch } from "#/orpc/config/jobs.server";
import { notifyEventJob } from "#/orpc/notification/jobs.server";

/*===== Recording Events =====*/
// The one way an event is written (PLAN.md 3.8): the syslog listener, the ping rounds, the watchdog and the daily report
// all come through here, so every event that may alert gets its `notify.event` run, queued in the same transaction as
// the row. Whether a channel's rule wants it is decided when the job runs, so a rule changed in between counts. A
// configuration change also queues the fetch that archives the new config (PLAN.md 3.5).

export type NewEvent = {
  type: EventType;
  at?: Date;
  deviceId?: number | null;
  actorUser?: string | null;
  actorIp?: string | null;
  data?: Record<string, unknown>;
  syslogMessageId?: number | null;
  /** The monitor's own doing: shown in the log, never sent. */
  isSystem?: boolean;
};

/**
 * A failed SSH login logs one line per auth method the client tries (PLAN.md 3.2), and the syslog listener folds lines
 * a few seconds apart into one event. Its notification waits a little, so it goes out with the final count. A MAC flap
 * waits longer: in the first half minute of a loop the other MACs join the event, and the message can say "loop".
 */
const NOTIFY_DELAY_SECONDS: Partial<Record<EventType, number>> = { login_failed: 10, mac_flap: 30, ip_duplicate: 10 };

/**
 * Inserts the events and queues a notification run for each one that isn't the system's, and a config fetch for each
 * logged configuration change (an `unlogged` one was found by a fetch, so it has its version already).
 *
 * @param db Pass the transaction the events belong to: the runs are queued only if it commits.
 * @returns The new events' IDs, in the order given.
 */
export async function recordEvents({ db, events }: { db: Database; events: NewEvent[] }): Promise<number[]> {
  if (events.length === 0) return [];
  const rows = await db
    .insert(event)
    .values(
      events.map((entry) => ({
        type: entry.type,
        at: entry.at ?? new Date(),
        deviceId: entry.deviceId ?? null,
        actorUser: entry.actorUser ?? null,
        actorIp: entry.actorIp ?? null,
        data: entry.data ?? {},
        syslogMessageId: entry.syslogMessageId ?? null,
        isSystem: entry.isSystem ?? false,
      })),
    )
    .returning({ id: event.id });
  const ids = rows.map((row) => row.id);
  for (const [index, entry] of events.entries()) {
    if (entry.type === "config_changed" && entry.deviceId && entry.data?.unlogged !== true) {
      await enqueueConfigFetch({
        deviceId: entry.deviceId,
        trigger: "syslog",
        delaySeconds: CONFIG_FETCH_DELAY_SECONDS,
        db,
      });
    }
    if (entry.isSystem) continue;
    const delay = NOTIFY_DELAY_SECONDS[entry.type];
    await notifyEventJob.enqueue({
      data: { eventId: ids[index] },
      db,
      options: delay ? { startAfter: delay } : undefined,
    });
  }
  return ids;
}
