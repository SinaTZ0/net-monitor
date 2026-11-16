import { z } from "zod";

import { db } from "#/db/client.server";
import { defineJob } from "#/lib/jobs.server";
import { createLogger } from "#/lib/logger.server";
import { recordDailyReport } from "#/orpc/report/service";

const log = createLogger("report");

/*===== report.daily =====*/
/** Every morning at 08:00 Tehran time (04:30 UTC): yesterday's summary to the channels (PLAN.md 3.6). */
export const reportDailyJob = defineJob({
  name: "report.daily",
  schema: z.object({}),
  cron: "30 4 * * *",
  run: async () => {
    const day = await recordDailyReport({ db });
    if (day) log.info({ day }, "daily report recorded");
  },
});
