import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "#/db/client.server";
import type { Database } from "#/db/client.server";
import { area, building, device, event } from "#/db/schema";
import { addDeviceRange, addOtherDevice, addSwitch, moveDevices, updateDevice } from "#/orpc/device/service";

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

const newBuilding = async (tx: Database) => {
  const [home] = await tx
    .insert(building)
    .values({ name: `test-${Date.now()}` })
    .returning({ id: building.id });
  return home.id;
};

const account = { username: "monitor", password: "secret" };
const found = (hostname: string, model: string) => async () =>
  ({ kind: "found", facts: { hostname, model, osVersion: null, serial: null } }) as const;

describe("addSwitch", () => {
  it("stores a switch unfinished, named by its hostname, a core by its model, and continues it at its address", async () => {
    await inRollback(async (tx) => {
      // TEST-NET addresses: nothing real answers there. Its address typed with Persian digits.
      const add = () =>
        addSwitch({
          db: tx,
          input: { mgmtIp: "۱۹۲.0.2.30", buildingId: null },
          account,
          identify: found("core_901", "WS-C4507R+E"),
          activate: async () => ({ kind: "ready", missing: [] }),
          readCdp: async () => ({ kind: "read", count: 0 }),
        });

      const result = await add();
      expect(result).toMatchObject({ kind: "added", name: "core_901" });
      const [row] = await tx.select().from(device).where(eq(device.mgmtIp, "192.0.2.30"));
      expect(row).toMatchObject({ kind: "core", buildingId: null, setupStage: "kind", source: "manual" });

      // The same address again: the unfinished switch, not a second one.
      expect(await add()).toEqual({ kind: "unfinished", deviceId: row.id, name: "core_901" });
    });
  });

  it("doesn't keep a switch the monitor can't sign in to by the row", async () => {
    await inRollback(async (tx) => {
      const result = await addSwitch({
        db: tx,
        input: { mgmtIp: "192.0.2.31", buildingId: null },
        account,
        identify: found("s_903", "WS-C2960G-24TC-L"),
        activate: async () => ({ kind: "failed", reason: "the switch refused the login" }),
      });

      expect(result).toEqual({ kind: "not-ready", cause: "failed", reason: "the switch refused the login" });
      const rows = await tx.select({ id: device.id }).from(device).where(eq(device.mgmtIp, "192.0.2.31"));
      expect(rows).toHaveLength(0);
    });
  });
});

describe("addOtherDevice", () => {
  it("stores a printer with its icon and no building, and refuses a taken address", async () => {
    await inRollback(async (tx) => {
      const input = {
        kind: "other",
        name: " printer_1 ",
        mgmtIp: "192.0.2.40",
        icon: "printer",
        buildingId: null,
      } as const;
      const result = await addOtherDevice({ db: tx, input });

      expect(result.kind).toBe("added");
      const [row] = await tx.select().from(device).where(eq(device.mgmtIp, "192.0.2.40"));
      expect(row).toMatchObject({ name: "printer_1", kind: "other", icon: "printer", buildingId: null });

      const again = await addOtherDevice({ db: tx, input: { ...input, name: "" } });
      expect(again.kind === "invalid" && Object.keys(again.fields).toSorted()).toEqual(["mgmtIp", "name"]);
    });
  });
});

describe("addDeviceRange", () => {
  it("stores each switch it signs in to unfinished, joins an unfinished one, and says why the others weren't", async () => {
    await inRollback(async (tx) => {
      const buildingId = await newBuilding(tx);
      await tx.insert(device).values([
        { name: "test-old", kind: "switch", mgmtIp: "192.0.2.33", buildingId },
        { name: "test-half", kind: "switch", mgmtIp: "192.0.2.34", buildingId, setupStage: "setup" },
      ]);
      const addresses = ["192.0.2.30", "192.0.2.31", "192.0.2.32", "192.0.2.33", "192.0.2.34", "192.0.2.35"];

      const results = [];
      for await (const result of addDeviceRange({
        db: tx,
        input: { from: "192.0.2.30", to: "192.0.2.35", buildingId },
        addresses,
        account,
        identify: async ({ address }) => {
          if (address === "192.0.2.30") return { kind: "silent" };
          if (address === "192.0.2.31") return { kind: "failed", reason: "the switch refused the user or password" };
          const hostname = address === "192.0.2.32" ? "s_932" : "core_935";
          const model = address === "192.0.2.32" ? "WS-C2960G-24TC-L" : "WS-C4507R+E";
          return { kind: "found", facts: { hostname, model, osVersion: null, serial: null } };
        },
        activate: async () => ({ kind: "ready", missing: [] }),
        readCdp: async () => ({ kind: "read", count: 0 }),
      })) {
        results.push(result);
      }

      const byAddress = Object.fromEntries(results.map((result) => [result.address, result]));
      expect(byAddress["192.0.2.30"]).toMatchObject({ outcome: "silent", deviceId: null });
      expect(byAddress["192.0.2.31"]).toMatchObject({
        outcome: "failed",
        reason: "the switch refused the user or password",
      });
      expect(byAddress["192.0.2.32"]).toMatchObject({ outcome: "added", name: "s_932", kind: "switch" });
      expect(byAddress["192.0.2.33"]).toMatchObject({ outcome: "exists", name: "test-old" });
      expect(byAddress["192.0.2.34"]).toMatchObject({ outcome: "unfinished", name: "test-half" });
      expect(byAddress["192.0.2.35"]).toMatchObject({ outcome: "added", name: "core_935", kind: "core" });

      const rows = await tx
        .select({ name: device.name, mgmtIp: device.mgmtIp, kind: device.kind, setupStage: device.setupStage })
        .from(device)
        .where(inArray(device.mgmtIp, addresses));
      expect(rows.toSorted((a, b) => a.mgmtIp.localeCompare(b.mgmtIp))).toEqual([
        { name: "s_932", mgmtIp: "192.0.2.32", kind: "switch", setupStage: "kind" },
        { name: "test-old", mgmtIp: "192.0.2.33", kind: "switch", setupStage: null },
        { name: "test-half", mgmtIp: "192.0.2.34", kind: "switch", setupStage: "setup" },
        { name: "core_935", mgmtIp: "192.0.2.35", kind: "core", setupStage: "kind" },
      ]);
    });
  });
});

/*===== Moving Several =====*/
describe("moveDevices", () => {
  it("lays a device out again when its floor changes, and leaves its upstream device", async () => {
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
  it("marks a switch a core and records the change", async () => {
    await inRollback(async (tx) => {
      const buildingId = await newBuilding(tx);
      const [core] = await tx
        .insert(device)
        .values({ name: "core_9", kind: "switch", mgmtIp: "192.0.2.50", buildingId, model: "WS-C4500X-32" })
        .returning({ id: device.id });
      const edit = { deviceId: core.id, mgmtIp: "192.0.2.50", name: "", model: "", icon: null };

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
