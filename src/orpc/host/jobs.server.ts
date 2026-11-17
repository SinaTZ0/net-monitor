import { z } from "zod";

import { db } from "#/db/client.server";
import { defineJob } from "#/lib/jobs.server";
import { createLogger } from "#/lib/logger.server";
import { archiveAccount } from "#/orpc/config/service";
import { allArpCoreIds, readCoreArp } from "#/orpc/host/service";

const log = createLogger("host");

/*===== host.arp-read =====*/
/**
 * Reads one core's ARP table (`readCoreArp`). Queued with `singletonKey` = the device ID on a `stately` queue, so a
 * core already waiting isn't queued twice. A failure isn't retried: it shows on the page, and the next round is at
 * most 5 minutes away.
 */
export const hostArpReadJob = defineJob({
  name: "host.arp-read",
  schema: z.object({ deviceId: z.int().positive() }),
  policy: "stately",
  retryLimit: 0,
  // One SSH command of at most 30 s (`ssh.server.ts`), with room to spare.
  expireInSeconds: 90,
  // Someone may be waiting on find a host for an IP's answer.
  pollSeconds: 0.5,
  run: async ({ deviceId }) => {
    const outcome = await readCoreArp({ db, deviceId });
    if (outcome.kind === "failed") log.info({ deviceId, reason: outcome.reason }, "arp table read failed");
  },
});

/** Queues a read of each core, one a core already waiting keeps. */
export async function enqueueArpReads(deviceIds: number[]) {
  for (const deviceId of deviceIds) {
    await hostArpReadJob.enqueue({ data: { deviceId }, options: { singletonKey: String(deviceId) } });
  }
}

/*===== host.arp-read-all =====*/
/**
 * Every 5 minutes (`HOST_ARP_EVERY_MINUTES`): a read of every core's ARP table, one SSH login each. Often enough that a
 * DHCP lease handed to another machine, or two machines fighting over one IP, shows within minutes.
 */
export const hostArpReadAllJob = defineJob({
  name: "host.arp-read-all",
  schema: z.object({}),
  cron: "*/5 * * * *",
  run: async () => {
    if (!archiveAccount()) return;
    const deviceIds = await allArpCoreIds(db);
    await enqueueArpReads(deviceIds);
    log.debug({ cores: deviceIds.length }, "arp table reads queued");
  },
});
