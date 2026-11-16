import type { RegisteredJob } from "#/lib/jobs.server";
import { collectorWatchdogJob } from "#/orpc/collector/jobs.server";

/*===== Jobs =====*/
/**
 * Every job the app runs (docs/backend/jobs.md). A job that isn't listed here can still be queued, but nothing runs
 * it: add each new one.
 */
export const jobs: RegisteredJob[] = [collectorWatchdogJob];
