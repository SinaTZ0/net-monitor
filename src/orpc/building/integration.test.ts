import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "#/db/client.server";
import type { Database } from "#/db/client.server";
import { area, building, device } from "#/db/schema";
import { createArea, createBuilding, removeArea, removeBuilding } from "#/orpc/building/service";

/*===== Buildings and Floors =====*/
// Runs against the real database (`DATABASE_URL`, after `pnpm db:migrate`), inside a transaction that is rolled back.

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

afterAll(async () => {
  await db.$client.end();
});

/** A building with one floor, made through the services. */
async function buildingWithFloor(tx: Database) {
  const made = await createBuilding({ db: tx, input: { name: `test-building-${Date.now()}` } });
  if (made.kind !== "success") throw new Error("building not created");
  const floor = await createArea({
    db: tx,
    input: { buildingId: made.id, name: "floor", kind: "floor", sort: 1, box: null },
  });
  if (floor.kind !== "success") throw new Error("floor not created");
  return { buildingId: made.id, areaId: floor.id };
}

describe("buildings and floors", () => {
  it("refuses a second building or floor with a name already in use", async () => {
    await inRollback(async (tx) => {
      const { buildingId } = await buildingWithFloor(tx);
      const [{ name }] = await tx.select({ name: building.name }).from(building).where(eq(building.id, buildingId));

      expect(await createBuilding({ db: tx, input: { name } })).toMatchObject({ kind: "invalid" });
      expect(
        await createArea({ db: tx, input: { buildingId, name: "floor", kind: "floor", sort: 2, box: null } }),
      ).toMatchObject({
        kind: "invalid",
        fields: { name: expect.any(String) },
      });
    });
  });

  it("deletes a floor and takes its devices off the map, keeping them in the building", async () => {
    await inRollback(async (tx) => {
      const { buildingId, areaId } = await buildingWithFloor(tx);
      // A TEST-NET address: nothing real answers there.
      const [placed] = await tx
        .insert(device)
        .values({
          name: "test-placed",
          kind: "switch",
          source: "manual",
          mgmtIp: "192.0.2.20",
          buildingId,
          areaId,
          side: "south",
          positionX: 40,
          positionY: 60,
        })
        .returning({ id: device.id });

      expect(await removeArea({ db: tx, areaId })).toEqual({ kind: "success", unplaced: 1 });

      const [row] = await tx.select().from(device).where(eq(device.id, placed.id));
      expect(row).toMatchObject({ buildingId, areaId: null, side: null, positionX: null, positionY: null });
    });
  });

  it("deletes a building only once it has no devices, and its floors with it", async () => {
    await inRollback(async (tx) => {
      const { buildingId, areaId } = await buildingWithFloor(tx);
      const [kept] = await tx
        .insert(device)
        .values({ name: "test-kept", kind: "other", source: "manual", mgmtIp: "192.0.2.21", buildingId })
        .returning({ id: device.id });

      expect(await removeBuilding({ db: tx, buildingId })).toEqual({ kind: "in-use", devices: 1 });

      await tx.delete(device).where(eq(device.id, kept.id));
      expect(await removeBuilding({ db: tx, buildingId })).toEqual({ kind: "success" });
      expect(await tx.select().from(area).where(eq(area.id, areaId))).toEqual([]);
    });
  });
});
