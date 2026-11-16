import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "#/db/client.server";
import type { Database } from "#/db/client.server";
import { building, device, event, notification, notificationChannel } from "#/db/schema";
import { createChannel, deliverEvent } from "#/orpc/notification/service";
import { SendError } from "#/orpc/notification/send.server";

/*===== Notifications =====*/
// Against the real database, each case rolled back: an event goes to the channels whose rules want it, a throttle
// holds back repeats and counts them in the next message, and a retry only resends what failed.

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

/** A device and a Bale channel with the default rules; `sent` collects what the fake channel got. */
async function setUp(tx: Database) {
  // Channels someone made in this database must not get the test's messages (rolled back with the rest).
  await tx.update(notificationChannel).set({ enabled: false });
  const [{ id: buildingId }] = await tx
    .insert(building)
    .values({ name: `test-building-${Date.now()}` })
    .returning({ id: building.id });
  const [{ id: deviceId }] = await tx
    .insert(device)
    .values({ name: "test-switch", kind: "switch", mgmtIp: "192.0.2.10", buildingId, source: "manual" })
    .returning({ id: device.id });
  await createChannel({
    db: tx,
    name: "test",
    config: { kind: "bale", token: "123456:abcdefghijklmnopqrstuvwxyz", chatId: "-100200", apiUrl: "" },
  });
  const sent: string[] = [];
  const send = async ({ text }: { text: string }) => {
    sent.push(text);
  };
  const addEvent = async (values: Partial<typeof event.$inferInsert> & { type: string }) => {
    const [row] = await tx
      .insert(event)
      .values({ deviceId, ...values })
      .returning({ id: event.id });
    return row.id;
  };
  return { deviceId, sent, send, addEvent };
}

/** A channel that answers with a server error. */
async function down(): Promise<void> {
  throw new SendError("HTTP 502");
}

afterAll(async () => {
  await db.$client.end();
});

describe("deliverEvent", () => {
  it("throttles failed logins from one source and counts the held ones in the next message", async () => {
    await inRollback(async (tx) => {
      const { sent, send, addEvent } = await setUp(tx);
      const failed = { type: "login_failed", actorUser: "guest", actorIp: "10.1.1.5", data: { attempts: 2 } };
      const t0 = Date.now();

      const first = await addEvent(failed);
      expect(await deliverEvent({ db: tx, eventId: first, origin: "", now: new Date(t0), send })).toMatchObject({
        sent: 1,
      });
      const second = await addEvent(failed);
      expect(
        await deliverEvent({ db: tx, eventId: second, origin: "", now: new Date(t0 + 60_000), send }),
      ).toMatchObject({ sent: 0, throttled: 1 });
      // Six minutes on, past the five-minute default: sent, and it says one more was held back.
      const third = await addEvent(failed);
      const later = await deliverEvent({ db: tx, eventId: third, origin: "", now: new Date(t0 + 360_000), send });
      expect(later).toMatchObject({ sent: 1 });
      expect(sent).toHaveLength(2);
      expect(sent[1]).toContain("test-switch");
      expect(sent[1]).toMatch(/[1۱]/);
    });
  });

  it("sends port events only for ports on the map's links", async () => {
    await inRollback(async (tx) => {
      const { sent, send, addEvent } = await setUp(tx);
      const access = await addEvent({ type: "port_down", data: { port: "Gi0/7", linkId: null } });
      const uplink = await addEvent({ type: "port_down", data: { port: "Gi0/24", linkId: 4 } });
      await deliverEvent({ db: tx, eventId: access, origin: "", send });
      await deliverEvent({ db: tx, eventId: uplink, origin: "", send });
      expect(sent).toHaveLength(1);
      expect(sent[0]).toContain("Gi0/24");
    });
  });

  it("records a failed send, throws for the retry, and the retry sends it once", async () => {
    await inRollback(async (tx) => {
      const { sent, send, addEvent } = await setUp(tx);
      const id = await addEvent({ type: "device_down" });
      await expect(deliverEvent({ db: tx, eventId: id, origin: "", send: down })).rejects.toThrow(/HTTP 502/);
      await deliverEvent({ db: tx, eventId: id, origin: "", send });
      await deliverEvent({ db: tx, eventId: id, origin: "", send });
      expect(sent).toHaveLength(1);
      const rows = await tx.select().from(notification).where(eq(notification.eventId, id));
      expect(rows).toMatchObject([{ status: "sent", attempts: 2, error: null }]);
    });
  });
});
