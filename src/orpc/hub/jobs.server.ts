import { z } from "zod";

import { db } from "#/db/client.server";
import { defineJob } from "#/lib/jobs.server";
import { createLogger } from "#/lib/logger.server";
import { archiveAccount } from "#/orpc/config/service";
import { allHubSwitchIds, readSwitchMacs } from "#/orpc/hub/service";

const log = createLogger("hub");

/*===== hub.read =====*/
/**
 * Reads one switch's MAC table (`readSwitchMacs`). Queued with `singletonKey` = the device ID on a `stately` queue, so
 * a switch already waiting isn't queued twice. A switch that can't be read isn't tried again: its failure shows on the
 * page, and the next round is at most half an hour away.
 */
export const hubReadJob = defineJob({
  name: "hub.read",
  schema: z.object({ deviceId: z.int().positive() }),
  policy: "stately",
  retryLimit: 0,
  // Two SSH commands of at most 30 s each (`ssh.server.ts`), with room to spare.
  expireInSeconds: 120,
  // Someone may be watching the page for these after "Read now".
  pollSeconds: 0.5,
  run: async ({ deviceId }) => {
    const outcome = await readSwitchMacs({ db, deviceId });
    if (outcome.kind === "failed") log.info({ deviceId, reason: outcome.reason }, "mac table read failed");
  },
});

/** Queues a read of each switch, one a switch already waiting keeps. */
export async function enqueueHubReads(deviceIds: number[]) {
  for (const deviceId of deviceIds) {
    await hubReadJob.enqueue({ data: { deviceId }, options: { singletonKey: String(deviceId) } });
  }
}

/*===== hub.read-all =====*/
/**
 * Every half hour (`HUB_READ_EVERY_MINUTES`): a read of every switch. A MAC leaves the table after 5 idle minutes, so
 * a hub busy only in the afternoon is caught by one of the rounds then. Each read is one SSH login of the monitor's
 * own account, which the audit log marks as the system's.
 */
export const hubReadAllJob = defineJob({
  name: "hub.read-all",
  schema: z.object({}),
  cron: "*/30 * * * *",
  run: async () => {
    if (!archiveAccount()) return;
    const deviceIds = await allHubSwitchIds(db);
    await enqueueHubReads(deviceIds);
    log.debug({ switches: deviceIds.length }, "mac table reads queued");
  },
});
