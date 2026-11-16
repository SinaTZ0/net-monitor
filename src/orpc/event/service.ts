import type { Database } from "#/db/client.server";
import { EVENT_TYPES } from "#/lib/network-constants";
import type { EventType } from "#/lib/network-constants";
import { EVENT_EXPORT_LIMIT, EVENT_PAGE_SIZE } from "#/orpc/event/contract";
import type { EventFilters, EventRow } from "#/orpc/event/contract";
import { findEvents } from "#/orpc/event/repository";

/*===== Audit Log =====*/

function toRow(row: Awaited<ReturnType<typeof findEvents>>[number]): EventRow | null {
  // A type a later version stopped writing would fail the output schema; such a row is left out instead.
  if (!EVENT_TYPES.includes(row.type as EventType)) return null;
  return {
    id: row.id,
    at: row.at,
    type: row.type as EventType,
    device: row.deviceId !== null && row.deviceName !== null ? { id: row.deviceId, name: row.deviceName } : null,
    sourceIp: row.sourceIp,
    actorUser: row.actorUser,
    actorIp: row.actorIp,
    data: row.data,
    isSystem: row.isSystem,
  };
}

/** One page of the log. `nextBefore` is what the next page passes as `before`; null on the last page. */
export async function listEvents({ db, filters }: { db: Database; filters: EventFilters & { before?: number } }) {
  // One row more than a page says whether there is another page.
  const rows = await findEvents({ db, filters, limit: EVENT_PAGE_SIZE + 1 });
  const page = rows.slice(0, EVENT_PAGE_SIZE);
  return {
    events: page.map(toRow).filter((row) => row !== null),
    nextBefore: rows.length > EVENT_PAGE_SIZE ? page.at(-1)!.id : null,
  };
}

/** Every matching event for a CSV export, up to `EVENT_EXPORT_LIMIT`. */
export async function exportEvents({ db, filters }: { db: Database; filters: EventFilters }) {
  const rows = await findEvents({ db, filters, limit: EVENT_EXPORT_LIMIT + 1 });
  return {
    events: rows
      .slice(0, EVENT_EXPORT_LIMIT)
      .map(toRow)
      .filter((row) => row !== null),
    truncated: rows.length > EVENT_EXPORT_LIMIT,
  };
}
