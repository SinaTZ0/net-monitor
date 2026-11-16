import { readFileSync } from "node:fs";

import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "#/db/client.server";
import type { Database } from "#/db/client.server";
import { building, configVersion, device, event } from "#/db/schema";
import { normalizeConfig } from "#/orpc/config/config-text";
import { fetchAndStoreConfig } from "#/orpc/config/service";

/*===== Config Archive =====*/
// Against the real database, each case rolled back: a fetch stores a version only when the config changed, links it
// to the logged change that caused it, and records a change no syslog told about as an event of its own.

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

const baseline = normalizeConfig(readFileSync("field-data/configs/s_013_2960g-confg.redacted.txt", "utf8"));
const changed = baseline.replace(" description Magazine\n", " description Room-205\n");
const account = { username: "nmon", password: "test" };

/** A switch with SSH on, and a fetch that reads whatever `config.current` holds at that moment. */
async function setUp(tx: Database) {
  const [{ id: buildingId }] = await tx
    .insert(building)
    .values({ name: `test-building-${Date.now()}` })
    .returning({ id: building.id });
  const [{ id: deviceId }] = await tx
    .insert(device)
    .values({
      name: "test-switch",
      kind: "switch",
      mgmtIp: "192.0.2.20",
      buildingId,
      source: "manual",
      sshEnabled: true,
    })
    .returning({ id: device.id });
  const config = { current: baseline };
  let clock = Date.now();
  const run = (trigger: "syslog" | "scheduled") =>
    fetchAndStoreConfig({
      db: tx,
      deviceId,
      trigger,
      account,
      fetch: async () => config.current,
      // Each fetch a minute after the last, so versions and events sort by time.
      now: () => new Date((clock += 60_000)),
    });
  const versions = () => tx.select().from(configVersion).where(eq(configVersion.deviceId, deviceId));
  const changeEvents = () =>
    tx
      .select()
      .from(event)
      .where(and(eq(event.deviceId, deviceId), eq(event.type, "config_changed")));
  return { deviceId, config, run, versions, changeEvents, clock: () => clock };
}

afterAll(async () => {
  await db.$client.end();
});

describe("fetchAndStoreConfig", () => {
  it("stores the first read and each change, nothing for an unchanged read, and links the logged change", async () => {
    await inRollback(async (tx) => {
      const { deviceId, config, run, versions, changeEvents, clock } = await setUp(tx);

      expect(await run("scheduled")).toMatchObject({ kind: "stored" });
      expect(await run("scheduled")).toMatchObject({ kind: "unchanged" });
      expect(await versions()).toHaveLength(1);

      // An admin changes a description; syslog records it; the fetch it queued reads the new config.
      const [{ id: eventId }] = await tx
        .insert(event)
        .values({ deviceId, type: "config_changed", at: new Date(clock() + 1000), actorUser: "admin" })
        .returning({ id: event.id });
      config.current = changed;
      const stored = await run("syslog");
      expect(stored).toMatchObject({ kind: "stored" });

      const rows = await versions();
      expect(rows).toHaveLength(2);
      expect(rows.find((row) => row.trigger === "syslog")).toMatchObject({ eventId, linesAdded: 1, linesRemoved: 1 });
      // The logged change is the only event: the fetch added none of its own.
      expect(await changeEvents()).toHaveLength(1);
    });
  });

  it("records a change no syslog told about as an unlogged change event", async () => {
    await inRollback(async (tx) => {
      const { config, run, versions, changeEvents } = await setUp(tx);
      await run("scheduled");
      config.current = changed;
      expect(await run("scheduled")).toMatchObject({ kind: "stored" });

      const events = await changeEvents();
      expect(events).toHaveLength(1);
      expect(events[0].data).toMatchObject({ unlogged: true, trigger: "scheduled", added: 1, removed: 1 });
      const latest = (await versions()).find((row) => row.trigger === "scheduled" && row.eventId !== null);
      expect(latest?.eventId).toBe(events[0].id);
    });
  });
});
