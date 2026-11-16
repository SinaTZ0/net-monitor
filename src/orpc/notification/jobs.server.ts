import { z } from "zod";

import { db } from "#/db/client.server";
import { env } from "#/env.server";
import { defineJob } from "#/lib/jobs.server";
import { createLogger } from "#/lib/logger.server";
import { deliverEvent } from "#/orpc/notification/service";

const log = createLogger("notify");

/*===== notify.event =====*/
/**
 * Sends one event to the channels whose rules want it (PLAN.md 3.6). Queued with the event (`recordEvents`), by the
 * collector or the app; run by the app. A failed channel fails the run, and pg-boss retries it with backoff: the
 * channels that already got the message are skipped then.
 */
export const notifyEventJob = defineJob({
  name: "notify.event",
  schema: z.object({ eventId: z.int().positive() }),
  // 2 s, 4 s, ... about 17 minutes in all: a chat service that is down for a few minutes still gets the message.
  retryLimit: 9,
  // A burst (a switch and the ones behind it going down) goes out at two messages a second, not one every two. One
  // worker, so two runs never check the same throttle at once.
  pollSeconds: 0.5,
  run: async ({ eventId }) => {
    const summary = await deliverEvent({ db, eventId, origin: env.BETTER_AUTH_URL });
    if (summary.sent + summary.throttled + summary.failed > 0) log.info({ eventId, ...summary }, "event notified");
  },
});
