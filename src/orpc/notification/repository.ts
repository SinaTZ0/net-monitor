import { and, asc, count, desc, eq, gt, inArray, sql } from "drizzle-orm";

import { device, event, notification, notificationChannel, notificationRule, syslogMessage } from "#/db/schema";
import type { Database } from "#/db/client.server";

/*===== Delivery =====*/
/** The event a `notify.event` run is about, with its device's name and the syslog sender's address. */
export async function findEventToNotify({ db, eventId }: { db: Database; eventId: number }) {
  const [row] = await db
    .select({
      id: event.id,
      type: event.type,
      at: event.at,
      deviceId: event.deviceId,
      deviceName: device.name,
      sourceIp: syslogMessage.sourceIp,
      actorUser: event.actorUser,
      actorIp: event.actorIp,
      data: event.data,
      isSystem: event.isSystem,
    })
    .from(event)
    .leftJoin(device, eq(device.id, event.deviceId))
    .leftJoin(syslogMessage, eq(syslogMessage.id, event.syslogMessageId))
    .where(eq(event.id, eventId));
  return row ?? null;
}

/** The enabled rules for an event type, on enabled channels. */
export async function findActiveRules({ db, eventType }: { db: Database; eventType: string }) {
  return db
    .select({
      channelId: notificationChannel.id,
      kind: notificationChannel.kind,
      configEncrypted: notificationChannel.configEncrypted,
      throttleSeconds: notificationRule.throttleSeconds,
    })
    .from(notificationRule)
    .innerJoin(notificationChannel, eq(notificationChannel.id, notificationRule.channelId))
    .where(
      and(
        eq(notificationRule.eventType, eventType),
        eq(notificationRule.enabled, true),
        eq(notificationChannel.enabled, true),
      ),
    )
    .orderBy(asc(notificationChannel.id));
}

export async function findDelivery({ db, eventId, channelId }: { db: Database; eventId: number; channelId: number }) {
  const [row] = await db
    .select({ id: notification.id, status: notification.status, attempts: notification.attempts })
    .from(notification)
    .where(and(eq(notification.eventId, eventId), eq(notification.channelId, channelId)))
    .limit(1);
  return row ?? null;
}

/** What makes two events "the same" for a throttle (PLAN.md 3.6): the type, the device and the source address. */
type Likeness = { channelId: number; type: string; deviceId: number | null; actorIp: string | null };

function sameAs({ channelId, type, deviceId, actorIp }: Likeness) {
  return and(
    eq(notification.channelId, channelId),
    eq(event.type, type),
    sql`${event.deviceId} is not distinct from ${deviceId}`,
    sql`${event.actorIp} is not distinct from ${actorIp}::inet`,
  );
}

/** When the channel last got a message about an event like this one, or null. */
export async function findLastSentLike({ db, ...likeness }: Likeness & { db: Database }): Promise<Date | null> {
  const [row] = await db
    .select({ sentAt: notification.sentAt })
    .from(notification)
    .innerJoin(event, eq(event.id, notification.eventId))
    .where(and(sameAs(likeness), eq(notification.status, "sent")))
    .orderBy(desc(notification.sentAt))
    .limit(1);
  return row?.sentAt ?? null;
}

/** How many events like this one a throttle held back since `since`. */
export async function countThrottledLike({ db, since, ...likeness }: Likeness & { db: Database; since: Date }) {
  const [row] = await db
    .select({ count: count() })
    .from(notification)
    .innerJoin(event, eq(event.id, notification.eventId))
    .where(and(sameAs(likeness), eq(notification.status, "throttled"), gt(notification.createdAt, since)));
  return row?.count ?? 0;
}

/** Writes one delivery's outcome: a new row, or the row of an earlier attempt. */
export async function saveDelivery({
  db,
  id,
  eventId,
  channelId,
  status,
  attempts,
  error,
}: {
  db: Database;
  id: number | null;
  eventId: number;
  channelId: number;
  status: "sent" | "failed" | "throttled";
  attempts: number;
  error: string | null;
}): Promise<void> {
  const values = { status, attempts, error, sentAt: status === "sent" ? new Date() : null };
  if (id === null) await db.insert(notification).values({ eventId, channelId, ...values });
  else await db.update(notification).set(values).where(eq(notification.id, id));
}

/*===== Settings =====*/
export async function findChannels({ db }: { db: Database }) {
  return db.select().from(notificationChannel).orderBy(asc(notificationChannel.id));
}

export async function findChannel({ db, id }: { db: Database; id: number }) {
  const [row] = await db.select().from(notificationChannel).where(eq(notificationChannel.id, id));
  return row ?? null;
}

export async function findRules({ db }: { db: Database }) {
  return db.select().from(notificationRule);
}

/** The latest deliveries, newest first, with what they were about. */
export async function findRecentDeliveries({ db, limit }: { db: Database; limit: number }) {
  return db
    .select({
      id: notification.id,
      createdAt: notification.createdAt,
      sentAt: notification.sentAt,
      status: notification.status,
      attempts: notification.attempts,
      error: notification.error,
      channelId: notification.channelId,
      eventType: event.type,
      deviceName: device.name,
    })
    .from(notification)
    .innerJoin(event, eq(event.id, notification.eventId))
    .leftJoin(device, eq(device.id, event.deviceId))
    .orderBy(desc(notification.id))
    .limit(limit);
}

export async function insertChannel({
  db,
  kind,
  name,
  configEncrypted,
  rules,
}: {
  db: Database;
  kind: string;
  name: string;
  configEncrypted: string;
  rules: { eventType: string; enabled: boolean; throttleSeconds: number }[];
}): Promise<number> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(notificationChannel)
      .values({ kind, name, configEncrypted })
      .returning({ id: notificationChannel.id });
    if (rules.length > 0)
      await tx.insert(notificationRule).values(rules.map((rule) => ({ ...rule, channelId: row.id })));
    return row.id;
  });
}

export async function updateChannelRow({
  db,
  id,
  values,
}: {
  db: Database;
  id: number;
  values: { name?: string; enabled?: boolean; kind?: string; configEncrypted?: string };
}): Promise<boolean> {
  const rows = await db
    .update(notificationChannel)
    .set(values)
    .where(eq(notificationChannel.id, id))
    .returning({ id: notificationChannel.id });
  return rows.length > 0;
}

export async function deleteChannelRow({ db, id }: { db: Database; id: number }): Promise<void> {
  await db.delete(notificationChannel).where(eq(notificationChannel.id, id));
}

export async function upsertRule({
  db,
  eventType,
  channelId,
  enabled,
  throttleSeconds,
}: {
  db: Database;
  eventType: string;
  channelId: number;
  enabled: boolean;
  throttleSeconds: number;
}): Promise<void> {
  await db
    .insert(notificationRule)
    .values({ eventType, channelId, enabled, throttleSeconds })
    .onConflictDoUpdate({
      target: [notificationRule.eventType, notificationRule.channelId],
      set: { enabled: sql`excluded.enabled` },
    });
}

export async function updateThrottle({
  db,
  eventType,
  seconds,
}: {
  db: Database;
  eventType: string;
  seconds: number;
}): Promise<void> {
  await db.update(notificationRule).set({ throttleSeconds: seconds }).where(eq(notificationRule.eventType, eventType));
}

/** Whether these channels exist, for a rule's channel. */
export async function channelsExist({ db, ids }: { db: Database; ids: number[] }): Promise<boolean> {
  const rows = await db
    .select({ id: notificationChannel.id })
    .from(notificationChannel)
    .where(inArray(notificationChannel.id, ids));
  return rows.length === new Set(ids).size;
}
