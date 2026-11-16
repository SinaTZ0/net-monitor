import { readFileSync } from "node:fs";

import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "#/db/client.server";
import type { Database } from "#/db/client.server";
import { building, configFetch, configVersion, device, event } from "#/db/schema";
import { normalizeConfig } from "#/orpc/config/config-text";
import { fetchAndStoreConfig, trustHostKey } from "#/orpc/config/service";
import { HostKeyMismatchError } from "#/orpc/config/ssh.server";

/*===== Config Archive =====*/
// Against the real database, each case rolled back: a fetch stores a version only when the config changed, links it
// to the logged change that caused it, and records a change no syslog told about as an event of its own. It pins the
// switch's SSH host key and refuses another until an admin trusts it, and the nightly fetch reports unsaved changes.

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

/**
 * A switch with SSH on, and a fetch that reads whatever `config` holds at that moment, refusing the switch's key the
 * way the SSH client does when it isn't the pinned one.
 */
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
  const config = { current: baseline, startup: baseline as string | null, hostKey: "SHA256:first" };
  let clock = Date.now();
  const run = (trigger: "syslog" | "scheduled") =>
    fetchAndStoreConfig({
      db: tx,
      deviceId,
      trigger,
      account,
      fetch: async ({ hostKey }) => {
        if (hostKey !== null && hostKey !== config.hostKey) throw new HostKeyMismatchError(config.hostKey);
        return { running: config.current, startup: config.startup, hostKey: config.hostKey };
      },
      // Each fetch a minute after the last, so versions and events sort by time.
      now: () => new Date((clock += 60_000)),
    });
  const versions = () => tx.select().from(configVersion).where(eq(configVersion.deviceId, deviceId));
  const eventsOf = (type: "config_changed" | "config_unsaved" | "ssh_host_key_changed") =>
    tx
      .select()
      .from(event)
      .where(and(eq(event.deviceId, deviceId), eq(event.type, type)));
  const changeEvents = () => eventsOf("config_changed");
  const status = async () => (await tx.select().from(configFetch).where(eq(configFetch.deviceId, deviceId)))[0];
  return { deviceId, config, run, versions, changeEvents, eventsOf, status, clock: () => clock };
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

  it("pins the host key on first use and refuses another, alerting once, until an admin trusts it", async () => {
    await inRollback(async (tx) => {
      const { deviceId, config, run, eventsOf, status } = await setUp(tx);
      await run("scheduled");
      expect(await status()).toMatchObject({ hostKey: "SHA256:first", offeredHostKey: null });

      config.hostKey = "SHA256:second";
      expect(await run("scheduled")).toMatchObject({ kind: "failed" });
      expect(await run("scheduled")).toMatchObject({ kind: "failed" });
      expect(await status()).toMatchObject({ hostKey: "SHA256:first", offeredHostKey: "SHA256:second" });
      const alerts = await eventsOf("ssh_host_key_changed");
      expect(alerts).toHaveLength(1);
      expect(alerts[0].data).toMatchObject({ pinned: "SHA256:first", offered: "SHA256:second" });

      expect(await trustHostKey({ db: tx, deviceId })).toBe(true);
      expect(await run("scheduled")).toMatchObject({ kind: "unchanged" });
      expect(await status()).toMatchObject({ hostKey: "SHA256:second", offeredHostKey: null, error: null });
    });
  });

  it("reports a running-config that differs from the startup-config from the nightly fetch only", async () => {
    await inRollback(async (tx) => {
      const { config, run, eventsOf, status } = await setUp(tx);
      await run("scheduled");
      expect(await status()).toMatchObject({ unsaved: false });

      // Changed and not saved: the fetch the change queued says nothing, the night's fetch does.
      config.current = changed;
      await run("syslog");
      expect(await status()).toMatchObject({ unsaved: true });
      expect(await eventsOf("config_unsaved")).toHaveLength(0);
      await run("scheduled");
      const reminders = await eventsOf("config_unsaved");
      expect(reminders).toHaveLength(1);
      expect(reminders[0].data).toMatchObject({ added: 1, removed: 1 });

      // An account that can't read the startup-config leaves it unknown, never unsaved.
      config.startup = null;
      await run("scheduled");
      expect(await status()).toMatchObject({ unsaved: null });
      expect(await eventsOf("config_unsaved")).toHaveLength(1);
    });
  });
});
