import { createHash } from "node:crypto";

import { and, eq, gt, inArray, isNull, ne } from "drizzle-orm";

import type { Database } from "#/db/client.server";
import { device, networkInterface } from "#/db/schema";

/*===== Simulated Port History =====*/
// `pnpm sim history` (PLAN.md 6): the simulated network as if the monitor had watched it for weeks, for the unused-port
// list (PLAN.md 3.12, item 5). The poller only ever writes "up now", so a network seeded today has no port that was
// last up a month ago, and no switch watched long enough for a never-used port to count. Development only: it writes
// to the database `pnpm sim` points at, and refuses production.

const DAY_MS = 86_400_000;

/** A number in [0, 1) fixed by `key`: the same port gets the same past on every run. */
function unit(key: string): number {
  return createHash("sha256").update(key).digest().readUInt32BE(0) / 2 ** 32;
}

/**
 * Moves every switch's added time back to `days` ago (unless it is older), and gives some of its ports that are down
 * now and were never seen up a last-up time: about a third weeks ago (31 days or more, unused), about one in six a few
 * days ago (in use, just off). The rest stay never seen up. Ports already seen up keep their time.
 *
 * @returns How many switches and ports it changed.
 */
export async function ageSimNetwork({ db, days, now = new Date() }: { db: Database; days: number; now?: Date }) {
  const watchedSince = new Date(now.getTime() - days * DAY_MS);
  const switches = await db
    .update(device)
    .set({ createdAt: watchedSince })
    .where(and(inArray(device.kind, ["switch", "core"]), gt(device.createdAt, watchedSince)))
    .returning({ id: device.id });
  const names = new Map(
    (
      await db
        .select({ id: device.id, name: device.name })
        .from(device)
        .where(inArray(device.kind, ["switch", "core"]))
    ).map((row) => [row.id, row.name]),
  );

  const ports = await db
    .select({ id: networkInterface.id, deviceId: networkInterface.deviceId, ifName: networkInterface.ifName })
    .from(networkInterface)
    .where(
      and(
        inArray(networkInterface.deviceId, [...names.keys()]),
        isNull(networkInterface.lastUpAt),
        ne(networkInterface.operStatus, "up"),
      ),
    );
  let changed = 0;
  for (const port of ports) {
    if (!/^(Gi|Fa|Te)\d/.test(port.ifName)) continue;
    const key = `${names.get(port.deviceId)}:${port.ifName}:history`;
    const pick = unit(key);
    // Within the watched time, so a port isn't up before the monitor knew the switch.
    const ago =
      pick < 0.33 && days > 31
        ? (31 + unit(`${key}:old`) * (days - 31)) * DAY_MS
        : pick < 0.5
          ? (1 + unit(`${key}:recent`) * Math.min(20, days - 1)) * DAY_MS
          : null;
    if (ago === null) continue;
    await db
      .update(networkInterface)
      .set({ lastUpAt: new Date(now.getTime() - ago) })
      .where(eq(networkInterface.id, port.id));
    changed += 1;
  }
  return { switches: switches.length, ports: changed };
}
