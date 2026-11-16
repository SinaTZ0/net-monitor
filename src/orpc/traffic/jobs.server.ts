import { z } from "zod";

import { db } from "#/db/client.server";
import { defineJob } from "#/lib/jobs.server";
import { rollupRecentTraffic } from "#/orpc/traffic/service";

/*===== Rollup =====*/
/**
 * Every 5 minutes, the raw samples of the finished buckets into `traffic_5m` (PLAN.md 3.8), which charts read beyond a
 * day and which outlives the raw samples' 7 days. Recomputes the last three buckets each run, so a missed run or a late
 * sample is caught up on the next.
 */
export const trafficRollupJob = defineJob({
  name: "traffic.rollup",
  schema: z.object({}),
  cron: "*/5 * * * *",
  // The next run covers this one's buckets again.
  retryLimit: 0,
  expireInSeconds: 4 * 60,
  run: async () => {
    await rollupRecentTraffic({ db });
  },
});
