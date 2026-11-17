import { z } from "zod";

import { db } from "#/db/client.server";
import { defineJob } from "#/lib/jobs.server";
import { createLogger } from "#/lib/logger.server";
import { CONFIG_TRIGGERS } from "#/lib/network-constants";
import type { ConfigTrigger } from "#/lib/network-constants";
import { findSshDeviceIds, findSshDeviceIdsAmong } from "#/orpc/config/repository";
import { fetchAndStoreConfig } from "#/orpc/config/service";

const log = createLogger("config");

/*===== config.fetch =====*/
/** How long after a change its fetch waits, so a burst of changes is read once, after the last (PLAN.md 3.5). */
export const CONFIG_FETCH_DELAY_SECONDS = 90;

/**
 * Reads one device's running-config and stores it if it changed. Queued with `singletonKey` = the device ID on a
 * `stately` queue: while one waits, another for the same device is dropped, so a burst of `CONFIG_I` gives one fetch.
 * A switch that can't be reached is tried again with backoff; the last failure stays on `/configs`.
 */
export const configFetchJob = defineJob({
  name: "config.fetch",
  schema: z.object({ deviceId: z.int().positive(), trigger: z.enum(CONFIG_TRIGGERS) }),
  policy: "stately",
  // 2 s, 4 s, 8 s: a switch busy with its own change is read again within a quarter of a minute.
  retryLimit: 3,
  // Two SSH commands of at most 30 s each (`ssh.server.ts`), with room to spare.
  expireInSeconds: 120,
  // One fetch takes a second or two; the default 2 s poll would make the nightly run (and "fetch all") of ~50
  // switches take twice as long as the fetches themselves.
  pollSeconds: 0.5,
  run: async ({ deviceId, trigger }) => {
    const outcome = await fetchAndStoreConfig({ db, deviceId, trigger });
    if (outcome.kind === "failed") throw new Error(`config fetch failed: ${outcome.reason}`);
    if (outcome.kind === "stored") log.info({ deviceId, trigger, versionId: outcome.versionId }, "config stored");
  },
});

/** Queues a fetch of one device, collapsed with any of its fetches still waiting. */
export function enqueueConfigFetch({
  deviceId,
  trigger,
  delaySeconds,
  db: transaction,
}: {
  deviceId: number;
  trigger: ConfigTrigger;
  delaySeconds?: number;
  db?: Parameters<typeof configFetchJob.enqueue>[0]["db"];
}) {
  return configFetchJob.enqueue({
    data: { deviceId, trigger },
    db: transaction,
    options: { singletonKey: String(deviceId), ...(delaySeconds ? { startAfter: delaySeconds } : {}) },
  });
}

/**
 * Queues a fetch of every device the archive reads: the nightly run, and an admin's "fetch all" (a new switch, or
 * the first versions after a rollout). Devices with a fetch already waiting keep that one.
 *
 * @returns How many devices that is.
 */
export async function enqueueAllConfigFetches({ trigger }: { trigger: "scheduled" | "manual" }): Promise<number> {
  const ids = await findSshDeviceIds({ db });
  for (const deviceId of ids) await enqueueConfigFetch({ deviceId, trigger });
  return ids.length;
}

/**
 * Queues a fetch of each of `deviceIds` the archive reads (the devices page's selection); the others are skipped.
 *
 * @returns How many were queued.
 */
export async function enqueueConfigFetches({ deviceIds }: { deviceIds: number[] }): Promise<number> {
  const ids = await findSshDeviceIdsAmong({ db, deviceIds });
  for (const deviceId of ids) await enqueueConfigFetch({ deviceId, trigger: "manual" });
  return ids.length;
}

/*===== config.fetch-all =====*/
/**
 * Nightly: a fetch of every device the archive reads, catching changes whose syslog was lost and any drift (PLAN.md
 * 3.5). 02:00 Tehran (22:30 UTC), when nobody is changing anything.
 */
export const configFetchAllJob = defineJob({
  name: "config.fetch-all",
  schema: z.object({}),
  cron: "30 22 * * *",
  run: async () => {
    const devices = await enqueueAllConfigFetches({ trigger: "scheduled" });
    log.info({ devices }, "nightly config fetches queued");
  },
});
