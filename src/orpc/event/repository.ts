import { and, desc, eq, gte, ilike, lt, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { device, event, syslogMessage } from "#/db/schema";
import type { Database } from "#/db/client.server";
import type { EventFilters } from "#/orpc/event/contract";

/*===== Audit Log Queries =====*/

/** Tehran's offset from UTC: fixed since Iran dropped daylight saving in 2022 (PLAN.md 2). */
const TEHRAN_OFFSET = "+03:30";

/** The start of a Tehran calendar day (`2026-11-16`) as a moment. */
export function tehranDayStart(day: string): Date {
  return new Date(`${day}T00:00:00${TEHRAN_OFFSET}`);
}

/** `%` and `_` typed into the user filter are matched as themselves. */
const escapeLike = (text: string) => text.replace(/[\\%_]/g, (char) => `\\${char}`);

function whereOf(filters: EventFilters & { before?: number }): SQL | undefined {
  const conditions: (SQL | undefined)[] = [
    filters.type ? eq(event.type, filters.type) : undefined,
    filters.deviceId ? eq(event.deviceId, filters.deviceId) : undefined,
    filters.user ? ilike(event.actorUser, `%${escapeLike(filters.user)}%`) : undefined,
    // `inet` has no LIKE: compared as text, which `host()` gives without the `/32`.
    filters.ip ? sql`host(${event.actorIp}) like ${`${escapeLike(filters.ip)}%`}` : undefined,
    filters.from ? gte(event.at, tehranDayStart(filters.from)) : undefined,
    // `to` is included: everything before the next day starts.
    filters.to ? lt(event.at, new Date(tehranDayStart(filters.to).getTime() + 86_400_000)) : undefined,
    filters.hideSystem ? eq(event.isSystem, false) : undefined,
    filters.before ? lt(event.id, filters.before) : undefined,
  ];
  return and(...conditions);
}

/**
 * Events matching the filters, newest first (by ID, which follows the time they were recorded). `limit` rows at most.
 */
export async function findEvents({
  db,
  filters,
  limit,
}: {
  db: Database;
  filters: EventFilters & { before?: number };
  limit: number;
}) {
  return db
    .select({
      id: event.id,
      at: event.at,
      type: event.type,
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
    .where(whereOf(filters))
    .orderBy(desc(event.id))
    .limit(limit);
}
