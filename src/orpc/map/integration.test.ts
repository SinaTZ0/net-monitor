import { inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "#/db/client.server";
import type { Database } from "#/db/client.server";
import { building, device } from "#/db/schema";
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
  it("moves the building's own devices and leaves another building's alone", async () => {
    await inRollback(async (tx) => {
      const [mine, theirs] = await tx
        .insert(building)
        .values([{ name: `test-mine-${Date.now()}` }, { name: `test-theirs-${Date.now()}` }])
        .returning({ id: building.id });
      const base = { kind: "switch", source: "manual" };
      // TEST-NET addresses: nothing real answers there.
      const [own, other] = await tx
        .insert(device)
        .values([
          { ...base, name: "test-own", mgmtIp: "192.0.2.10", buildingId: mine.id },
          { ...base, name: "test-other", mgmtIp: "192.0.2.11", buildingId: theirs.id, positionX: 5, positionY: 5 },
        ])
        .returning({ id: device.id });

      // A request for one building that names the other building's device too.
      const result = await saveMapPositions({
        db: tx,
        input: {
          buildingId: mine.id,
          areas: [],
          devices: [
            { id: own.id, x: 100, y: 200 },
            { id: other.id, x: 999, y: 999 },
          ],
        },
      });

      expect(result).toEqual({ kind: "success" });
      const rows = await tx
        .select({ id: device.id, x: device.positionX, y: device.positionY })
        .from(device)
        .where(inArray(device.id, [own.id, other.id]));
      expect(rows).toEqual(
        expect.arrayContaining([
          { id: own.id, x: 100, y: 200 },
          { id: other.id, x: 5, y: 5 },
        ]),
      );
    });
  });

  it("refuses a building that doesn't exist", async () => {
    const input = { buildingId: 2_147_483_000, areas: [], devices: [] };
    expect(await saveMapPositions({ db, input })).toEqual({ kind: "not-found" });
  });
});
