import { inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "#/db/client.server";
import type { Database } from "#/db/client.server";
import { area, building, device } from "#/db/schema";
import { saveMapPositions } from "#/orpc/map/service";

/*===== Map =====*/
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

describe("saveMapPositions", () => {
  it("moves the building's own devices and leaves another building's devices and floors alone", async () => {
    await inRollback(async (tx) => {
      const [mine, theirs] = await tx
        .insert(building)
        .values([{ name: `test-mine-${Date.now()}` }, { name: `test-theirs-${Date.now()}` }])
        .returning({ id: building.id });
      const base = { kind: "switch", source: "manual" };
      // TEST-NET addresses: nothing real answers there.
      const [own, other, moved] = await tx
        .insert(device)
        .values([
          { ...base, name: "test-own", mgmtIp: "192.0.2.10", buildingId: mine.id },
          { ...base, name: "test-other", mgmtIp: "192.0.2.11", buildingId: theirs.id, positionX: 5, positionY: 5 },
          { ...base, name: "test-moved", mgmtIp: "192.0.2.12", buildingId: mine.id, positionX: 7, positionY: 7 },
        ])
        .returning({ id: device.id });
      const [theirFloor] = await tx
        .insert(area)
        .values({ buildingId: theirs.id, name: "floor" })
        .returning({ id: area.id });

      // A request for one building that names the other building's device, and puts its own on the other's floor.
      const result = await saveMapPositions({
        db: tx,
        input: {
          buildingId: mine.id,
          areas: [],
          devices: [
            { id: own.id, areaId: null, side: null, x: 100, y: 200 },
            { id: other.id, areaId: null, side: null, x: 999, y: 999 },
            { id: moved.id, areaId: theirFloor.id, side: "south", x: 999, y: 999 },
          ],
          unplaced: [],
        },
      });

      expect(result).toEqual({ kind: "success" });
      const rows = await tx
        .select({ id: device.id, x: device.positionX, y: device.positionY })
        .from(device)
        .where(inArray(device.id, [own.id, other.id, moved.id]));
      expect(rows).toEqual(
        expect.arrayContaining([
          { id: own.id, x: 100, y: 200 },
          { id: other.id, x: 5, y: 5 },
          { id: moved.id, x: 7, y: 7 },
        ]),
      );
    });
  });

  it("refuses a building that doesn't exist", async () => {
    const input = { buildingId: 2_147_483_000, areas: [], devices: [], unplaced: [] };
    expect(await saveMapPositions({ db, input })).toEqual({ kind: "not-found" });
  });
});
