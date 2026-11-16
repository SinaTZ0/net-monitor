import { z } from "zod";

import { db } from "#/db/client.server";
import { defineJob } from "#/lib/jobs.server";
import { createLogger } from "#/lib/logger.server";
import { pruneOldRows } from "#/orpc/retention/service";

const log = createLogger("retention");

/*===== Prune =====*/
/** Nightly at 04:00 Tehran time (00:30 UTC), when nobody is looking at charts: old history out (PLAN.md 3.8). */
export const retentionPruneJob = defineJob({
  name: "retention.prune",
  schema: z.object({}),
  cron: "30 0 * * *",
  expireInSeconds: 30 * 60,
  run: async () => {
    const deleted = await pruneOldRows({ db });
    log.info({ deleted }, "old rows pruned");
  },
});
