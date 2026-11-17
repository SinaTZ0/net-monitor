import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "#/db/client.server";
import type { Database } from "#/db/client.server";
import { area, building, device, event } from "#/db/schema";
import { addDeviceRange, createDevice, moveDevices, updateDevice } from "#/orpc/device/service";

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
      expect(row).toMatchObject({ name: "ap_901", mgmtIp: "192.0.2.20", source: "manual" });
    });
  });

  it("doesn't keep a switch the monitor can't sign in to", async () => {
    await inRollback(async (tx) => {
      // The first look works, the sign-in by the row doesn't: the row it needed goes again.
      const result = await createDevice({
        db: tx,
        input: { ...fields, name: "s_903", mgmtIp: "192.0.2.22", buildingId: await newBuilding(tx) },
        account: { username: "monitor", password: "secret" },
        identify: async () => ({
          kind: "found",
          facts: { hostname: "s_903", model: null, osVersion: null, serial: null },
        }),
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

describe("addDeviceRange", () => {
  it("adds only the switches the monitor signs in to, named by their own hostname", async () => {
    await inRollback(async (tx) => {
      const buildingId = await newBuilding(tx);
      await tx.insert(device).values({ name: "test-old", kind: "switch", mgmtIp: "192.0.2.33", buildingId });
      const addresses = ["192.0.2.30", "192.0.2.31", "192.0.2.32", "192.0.2.33"];

      const results = [];
      for await (const result of addDeviceRange({
        db: tx,
        input: { from: "192.0.2.30", to: "192.0.2.33", buildingId, areaId: null, parentDeviceId: null },
        addresses,
        account: { username: "monitor", password: "secret" },
        identify: async ({ address }) => {
          if (address === "192.0.2.30") return { kind: "silent" };
          if (address === "192.0.2.31") return { kind: "failed", reason: "the switch refused the user or password" };
          return {
            kind: "found",
            facts: { hostname: "s_932", model: "WS-C2960G-24TC-L", osVersion: null, serial: null },
          };
        },
        activate: async () => ({ kind: "ready", missing: [] }),
      })) {
        results.push(result);
      }

      const byAddress = Object.fromEntries(results.map((result) => [result.address, result.outcome]));
      expect(byAddress).toEqual({
        "192.0.2.30": "silent",
        "192.0.2.31": "failed",
        "192.0.2.32": "added",
        "192.0.2.33": "exists",
      });
      const rows = await tx
        .select({ name: device.name, mgmtIp: device.mgmtIp, model: device.model })
        .from(device)
        .where(inArray(device.mgmtIp, addresses));
      expect(rows.toSorted((a, b) => a.mgmtIp.localeCompare(b.mgmtIp))).toEqual([
        { name: "s_932", mgmtIp: "192.0.2.32", model: "WS-C2960G-24TC-L" },
        { name: "test-old", mgmtIp: "192.0.2.33", model: null },
      ]);
    });
  });
});

/*===== Moving Several =====*/
describe("moveDevices", () => {
  it("refuses a parent below a moved device, and lays a device out again when its floor changes", async () => {
    await inRollback(async (tx) => {
      const buildingId = await newBuilding(tx);
      const [floor] = await tx.insert(area).values({ buildingId, name: "1" }).returning({ id: area.id });
      const insert = async (name: string, mgmtIp: string, parentDeviceId: number | null) => {
        const [row] = await tx
          .insert(device)
          .values({
            name,
            mgmtIp,
            kind: "switch",
            buildingId,
            parentDeviceId,
            positionX: 10,
            positionY: 20,
            side: "south",
          })
          .returning({ id: device.id });
        return row.id;
      };
      // A chain: top ← middle ← bottom.
      const top = await insert("s_top", "192.0.2.40", null);
      const middle = await insert("s_middle", "192.0.2.41", top);
      const bottom = await insert("s_bottom", "192.0.2.42", middle);

      // Moving the top under the bottom would make a loop that never reaches the core.
      const loop = await moveDevices({
        db: tx,
        input: { deviceIds: [top], buildingId, areaId: null, parentDeviceId: bottom },
      });
      expect(loop).toEqual({ kind: "invalid", fields: { parentDeviceId: expect.any(String) } });

      // Onto a floor, each keeping its parent: the old place on the map is dropped.
      const moved = await moveDevices({ db: tx, input: { deviceIds: [middle, bottom], buildingId, areaId: floor.id } });
      expect(moved).toEqual({ kind: "moved", moved: 2 });
      const rows = await tx
        .select({
          id: device.id,
          areaId: device.areaId,
          parent: device.parentDeviceId,
          x: device.positionX,
          side: device.side,
        })
        .from(device)
        .where(inArray(device.id, [top, middle, bottom]))
        .orderBy(device.id);
      expect(rows).toEqual([
        { id: top, areaId: null, parent: null, x: 10, side: "south" },
        { id: middle, areaId: floor.id, parent: top, x: null, side: null },
        { id: bottom, areaId: floor.id, parent: middle, x: null, side: null },
      ]);
    });
  });
});

/*===== Editing =====*/
describe("updateDevice", () => {
  it("marks a switch a core and records the change, and refuses an upstream device below it", async () => {
    await inRollback(async (tx) => {
      const buildingId = await newBuilding(tx);
      const [core] = await tx
        .insert(device)
        .values({ name: "core_9", kind: "switch", mgmtIp: "192.0.2.50", buildingId, model: "WS-C4500X-32" })
        .returning({ id: device.id });
      const [access] = await tx
        .insert(device)
        .values({ name: "s_951", kind: "switch", mgmtIp: "192.0.2.51", buildingId, parentDeviceId: core.id })
        .returning({ id: device.id });
      const edit = { deviceId: core.id, mgmtIp: "192.0.2.50", parentDeviceId: null, name: "", model: "" };

      // The switch below it can't be its upstream device.
      const loop = await updateDevice({
        db: tx,
        input: { ...edit, kind: "core", parentDeviceId: access.id },
        actor: "admin",
      });
      expect(loop).toEqual({ kind: "invalid", fields: { parentDeviceId: expect.any(String) } });

      // A core keeps the name and model its own `show version` gave, whatever the form sends.
      const saved = await updateDevice({ db: tx, input: { ...edit, kind: "core" }, actor: "admin" });
      expect(saved).toEqual({ kind: "updated", changed: ["kind"] });
      const [row] = await tx
        .select({ kind: device.kind, name: device.name, model: device.model })
        .from(device)
        .where(eq(device.id, core.id));
      expect(row).toEqual({ kind: "core", name: "core_9", model: "WS-C4500X-32" });
      const events = await tx
        .select({ type: event.type, actorUser: event.actorUser, data: event.data })
        .from(event)
        .where(eq(event.deviceId, core.id));
      expect(events).toEqual([
        {
          type: "device_edited",
          actorUser: "admin",
          data: { changes: [{ field: "kind", from: "switch", to: "core" }] },
        },
      ]);
    });
  });
});
