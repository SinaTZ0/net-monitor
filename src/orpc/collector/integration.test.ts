import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { runPingRound } from "#/collector/reachability.server";
import type { HitCounts } from "#/collector/reachability.server";
import { db } from "#/db/client.server";
import type { Database } from "#/db/client.server";
import { building, collectorHeartbeat, device, deviceStatus, event } from "#/db/schema";
import { recordStaleCollector } from "#/orpc/collector/service";

/*===== Collector =====*/
// Runs against the real database (`DATABASE_URL`, after `pnpm db:migrate`), each case inside a transaction that is
// rolled back, so neither the devices it adds nor the heartbeat it moves outlive the test.

/** Runs `fn` in a transaction and rolls it back. */
async function inRollback(fn: (tx: Database) => Promise<void>): Promise<void> {
  const rollback = new Error("rollback");
  await db
    .transaction(async (tx) => {
      await fn(tx);
      throw rollback;
    })
    .catch((error: unknown) => {
      if (error !== rollback) throw error;
    });
}

/** A stand-in for fping: every test address answers in 1.5 ms, or none does. */
function answers(alive: boolean) {
  return async (addresses: string[]) =>
    new Map(addresses.map((address) => [address, alive && address.startsWith("192.0.2.") ? 1.5 : null]));
}

afterAll(async () => {
  await db.$client.end();
});

describe("runPingRound", () => {
  it("marks a dead switch down after three rounds and its child unreachable, with one event each", async () => {
    await inRollback(async (tx) => {
      const [{ id: buildingId }] = await tx
        .insert(building)
        .values({ name: `test-building-${Date.now()}` })
        .returning({ id: building.id });
      const base = { kind: "switch", buildingId, source: "manual" };
      // TEST-NET addresses: nothing real answers there.
      const [parent] = await tx
        .insert(device)
        .values({ ...base, name: "test-parent", mgmtIp: "192.0.2.1" })
        .returning({ id: device.id });
      const [child] = await tx
        .insert(device)
        .values({ ...base, name: "test-child", mgmtIp: "192.0.2.2", parentDeviceId: parent.id })
        .returning({ id: device.id });
      const ids = [parent.id, child.id];

      /*------ Both Answer, Then Neither ------*/
      const hits: HitCounts = new Map();
      await runPingRound({ db: tx, hits, ping: answers(true) });
      const [upSince] = await tx.select().from(deviceStatus).where(eq(deviceStatus.deviceId, parent.id));
      for (let round = 0; round < 4; round++) await runPingRound({ db: tx, hits, ping: answers(false) });

      /*------ States and Events ------*/
      const statuses = await tx.select().from(deviceStatus).where(inArray(deviceStatus.deviceId, ids));
      const stateOf = (id: number) => statuses.find((status) => status.deviceId === id);
      expect(stateOf(parent.id)).toMatchObject({ state: "down", consecutiveFail: 4 });
      expect(stateOf(child.id)).toMatchObject({ state: "unreachable" });
      // `since` moved when the state changed, not on every round.
      expect(stateOf(parent.id)!.since.getTime()).toBeGreaterThan(upSince.since.getTime());

      const events = await tx
        .select({ deviceId: event.deviceId, type: event.type })
        .from(event)
        .where(inArray(event.deviceId, ids));
      expect(events).toEqual(
        expect.arrayContaining([
          { deviceId: parent.id, type: "device_down" },
          { deviceId: child.id, type: "device_unreachable" },
        ]),
      );
      expect(events).toHaveLength(2);
    });
  });
});

describe("recordStaleCollector", () => {
  it("records one event per outage, and none for a collector that never ran", async () => {
    await inRollback(async (tx) => {
      const now = new Date();
      // Counted against what's there already: a development database has older outages of its own.
      const staleEvents = async () =>
        (await tx.select({ id: event.id }).from(event).where(eq(event.type, "collector_stale"))).length;
      const before = await staleEvents();
      await tx.delete(collectorHeartbeat);
      expect(await recordStaleCollector({ db: tx, now })).toBe(false);

      // Two minutes without a heartbeat.
      await tx.insert(collectorHeartbeat).values({ id: 1, at: new Date(now.getTime() - 120_000), version: "test" });
      expect(await recordStaleCollector({ db: tx, now })).toBe(true);
      expect(await recordStaleCollector({ db: tx, now: new Date(now.getTime() + 60_000) })).toBe(false);

      // Back, then gone again: a new outage.
      await tx.update(collectorHeartbeat).set({ at: new Date(now.getTime() + 30_000) });
      expect(await recordStaleCollector({ db: tx, now: new Date(now.getTime() + 200_000) })).toBe(true);
      expect((await staleEvents()) - before).toBe(2);
    });
  });
});
