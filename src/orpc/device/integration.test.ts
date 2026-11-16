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
  activate: true,
};

const newBuilding = async (tx: Database) => {
  const [home] = await tx
    .insert(building)
    .values({ name: `test-${Date.now()}` })
    .returning({ id: building.id });
  return home.id;
};

describe("createDevice", () => {
  it("stores a typed-in access point, its address with Latin digits, watched at once", async () => {
    await inRollback(async (tx) => {
      // TEST-NET addresses: nothing real answers there.
      const result = await createDevice({
        db: tx,
        input: { ...fields, kind: "ap", name: " ap_901 ", mgmtIp: "۱۹۲.0.2.20", buildingId: await newBuilding(tx) },
      });

      expect(result.kind).toBe("added");
      if (result.kind !== "added") return;
      const [row] = await tx.select().from(device).where(eq(device.id, result.id));
      expect(row).toMatchObject({ name: "ap_901", mgmtIp: "192.0.2.20", source: "manual", pending: false });
    });
  });

  it("keeps a switch added without activating waiting, unwatched", async () => {
    await inRollback(async (tx) => {
      const result = await createDevice({
        db: tx,
        input: { ...fields, activate: false, name: "s_902", mgmtIp: "192.0.2.21", buildingId: await newBuilding(tx) },
      });

      expect(result.kind).toBe("waiting");
      if (result.kind !== "waiting") return;
      const [row] = await tx.select().from(device).where(eq(device.id, result.id));
      expect(row).toMatchObject({ pending: true, snmpEnabled: false, sshEnabled: false });
    });
  });

  it("doesn't keep a switch the monitor can't sign in to", async () => {
    await inRollback(async (tx) => {
      const result = await createDevice({
        db: tx,
        input: { ...fields, name: "s_903", mgmtIp: "192.0.2.22", buildingId: await newBuilding(tx) },
        activate: async () => ({ kind: "failed", reason: "the switch refused the login" }),
      });

      expect(result).toEqual({ kind: "not-ready", cause: "failed", reason: "the switch refused the login" });
      const rows = await tx.select({ id: device.id }).from(device).where(eq(device.mgmtIp, "192.0.2.22"));
      expect(rows).toHaveLength(0);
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
