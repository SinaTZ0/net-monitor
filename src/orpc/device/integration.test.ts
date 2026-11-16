import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "#/db/client.server";
import type { Database } from "#/db/client.server";
import { area, building, device } from "#/db/schema";
import { createDevice } from "#/orpc/device/service";

/*===== Adding a Device =====*/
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

const fields = {
  kind: "switch" as const,
  areaId: null,
  parentDeviceId: null,
  model: "",
  pending: false,
  snmpEnabled: true,
  sshEnabled: false,
};

describe("createDevice", () => {
  it("stores a typed-in device, its address with Latin digits", async () => {
    await inRollback(async (tx) => {
      const [home] = await tx
        .insert(building)
        .values({ name: `test-${Date.now()}` })
        .returning({ id: building.id });
      // TEST-NET addresses: nothing real answers there.
      const result = await createDevice({
        db: tx,
        input: { ...fields, name: " s_901 ", mgmtIp: "۱۹۲.0.2.20", buildingId: home.id },
      });

      expect(result.kind).toBe("success");
      if (result.kind !== "success") return;
      const [row] = await tx.select().from(device).where(eq(device.id, result.id));
      expect(row).toMatchObject({ name: "s_901", mgmtIp: "192.0.2.20", source: "manual", snmpEnabled: true });
    });
  });

  it("keeps a device waiting for setup unwatched", async () => {
    await inRollback(async (tx) => {
      const [home] = await tx
        .insert(building)
        .values({ name: `test-${Date.now()}` })
        .returning({ id: building.id });
      const result = await createDevice({
        db: tx,
        input: { ...fields, pending: true, sshEnabled: true, name: "s_902", mgmtIp: "192.0.2.21", buildingId: home.id },
      });

      expect(result.kind).toBe("success");
      if (result.kind !== "success") return;
      const [row] = await tx.select().from(device).where(eq(device.id, result.id));
      // The setup page turns them on once the switch has the monitor's lines.
      expect(row).toMatchObject({ pending: true, snmpEnabled: false, sshEnabled: false });
    });
  });

  it("refuses a taken address and another building's floor", async () => {
    await inRollback(async (tx) => {
      const [mine, theirs] = await tx
        .insert(building)
        .values([{ name: `test-mine-${Date.now()}` }, { name: `test-theirs-${Date.now()}` }])
        .returning({ id: building.id });
      const [floor] = await tx.insert(area).values({ buildingId: theirs.id, name: "floor" }).returning({ id: area.id });
      await tx.insert(device).values({ name: "test-old", kind: "switch", mgmtIp: "192.0.2.21", buildingId: mine.id });

      const result = await createDevice({
        db: tx,
        input: { ...fields, name: "test-new", mgmtIp: "192.0.2.21", buildingId: mine.id, areaId: floor.id },
      });

      expect(result.kind).toBe("invalid");
      if (result.kind !== "invalid") return;
      expect(Object.keys(result.fields).toSorted()).toEqual(["areaId", "mgmtIp"]);
    });
  });
});
