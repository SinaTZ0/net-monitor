import { z } from "zod";

import { db } from "#/db/client.server";
import { defineJob } from "#/lib/jobs.server";
import { createLogger } from "#/lib/logger.server";
import { recordStaleCollector } from "#/orpc/collector/service";

const log = createLogger("collector-jobs");

/*===== Watchdog =====*/
/**
 * Checks the collector's heartbeat every minute, from the app's side, and records a `collector_stale` event when it
 * stopped (PLAN.md 3.1). The collector can't report its own death; this is what notices it.
 */
export const collectorWatchdogJob = defineJob({
  name: "collector.watchdog",
  schema: z.object({}),
  cron: "* * * * *",
  // The next minute checks again.
  retryLimit: 0,
  expireInSeconds: 60,
  run: async () => {
    if (await recordStaleCollector({ db })) log.warn("the collector's heartbeat stopped");
  },
});
