import type { RegisteredJob } from "#/lib/jobs.server";
import { collectorWatchdogJob } from "#/orpc/collector/jobs.server";
import { configFetchAllJob, configFetchJob } from "#/orpc/config/jobs.server";
import { hostArpReadAllJob, hostArpReadJob } from "#/orpc/host/jobs.server";
import { hubReadAllJob, hubReadJob } from "#/orpc/hub/jobs.server";
import { notifyEventJob } from "#/orpc/notification/jobs.server";
import { reportDailyJob } from "#/orpc/report/jobs.server";
import { retentionPruneJob } from "#/orpc/retention/jobs.server";
import { trafficRollupJob } from "#/orpc/traffic/jobs.server";

/*===== Jobs =====*/
/**
 * Every job the app runs (docs/backend/jobs.md). A job that isn't listed here can still be queued, but nothing runs
 * it: add each new one.
 */
export const jobs: RegisteredJob[] = [
  collectorWatchdogJob,
  trafficRollupJob,
  retentionPruneJob,
  notifyEventJob,
  reportDailyJob,
  configFetchJob,
  configFetchAllJob,
  hubReadJob,
  hubReadAllJob,
  hostArpReadJob,
  hostArpReadAllJob,
];
