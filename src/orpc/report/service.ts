import { sql } from "drizzle-orm";

import type { Database } from "#/db/client.server";
import { recordEvents } from "#/orpc/event/record.server";
import { tehranDayStart } from "#/orpc/event/repository";
import type { DailyReportData } from "#/orpc/notification/render";

/*===== Daily Report =====*/
// `report.daily` (PLAN.md 3.6): yesterday's logins, changes, outages and availability, sent every morning. Recorded as
// a `daily_report` event, so it goes through the rules, throttles and retries like everything else. Its arrival each
// morning is also the sign that the monitor itself is alive.

const DAY_MS = 86_400_000;

/** The Tehran calendar day before `now`'s, as `YYYY-MM-DD`. */
export function previousTehranDay(now: Date): string {
  // Tehran is UTC+03:30 all year, so shifting by the offset gives its wall clock in UTC fields.
  const tehranNow = new Date(now.getTime() + 3.5 * 3_600_000);
  return new Date(tehranNow.getTime() - DAY_MS).toISOString().slice(0, 10);
}

/** Down time per device inside [start, end), from its down and up events and the state it was in at `start`. */
export function downTimes({
  start,
  end,
  before,
  changes,
}: {
  start: Date;
  end: Date;
  /** Each device's last `device_down` or `device_up` before `start`. */
  before: { deviceId: number; type: string }[];
  /** The `device_down` and `device_up` events inside the range, oldest first. */
  changes: { deviceId: number; type: string; at: Date }[];
}): Map<number, number> {
  const downSince = new Map<number, number>();
  for (const row of before) if (row.type === "device_down") downSince.set(row.deviceId, start.getTime());
  const total = new Map<number, number>();
  const add = (deviceId: number, ms: number) => total.set(deviceId, (total.get(deviceId) ?? 0) + ms);
  for (const change of changes) {
    const since = downSince.get(change.deviceId);
    if (change.type === "device_down" && since === undefined) downSince.set(change.deviceId, change.at.getTime());
    if (change.type === "device_up" && since !== undefined) {
      add(change.deviceId, change.at.getTime() - since);
      downSince.delete(change.deviceId);
    }
  }
  for (const [deviceId, since] of downSince) add(deviceId, end.getTime() - since);
  return total;
}

/** Builds the report for one Tehran day. */
export async function buildDailyReport({ db, day }: { db: Database; day: string }): Promise<DailyReportData> {
  const start = tehranDayStart(day);
  const end = new Date(start.getTime() + DAY_MS);
  const range = sql`at >= ${start.toISOString()} and at < ${end.toISOString()}`;

  /*------ Logins and Changes ------*/
  const counts = await db.execute<{ logins: string; failed: string; changes: string; outages: string }>(sql`
    select
      count(*) filter (where type = 'login_success') as logins,
      coalesce(sum(coalesce((data->>'attempts')::int, 1)) filter (where type = 'login_failed'), 0) as failed,
      count(*) filter (where type = 'config_changed') as changes,
      count(*) filter (where type = 'device_down') as outages
    from event where ${range} and not is_system
  `);
  const changed = await db.execute<{ name: string; count: string }>(sql`
    select d.name, count(*) as count from event e join device d on d.id = e.device_id
    where e.type = 'config_changed' and not e.is_system and e.at >= ${start.toISOString()}
      and e.at < ${end.toISOString()}
    group by d.name order by count(*) desc, d.name limit 10
  `);

  /*------ Availability ------*/
  const before = await db.execute<{ device_id: number; type: string }>(sql`
    select distinct on (device_id) device_id, type from event
    where type in ('device_down', 'device_up') and device_id is not null and at < ${start.toISOString()}
    order by device_id, at desc
  `);
  const changes = await db.execute<{ device_id: number; type: string; at: string }>(sql`
    select device_id, type, at from event
    where type in ('device_down', 'device_up') and device_id is not null and ${range}
    order by at, id
  `);
  const devices = await db.execute<{ id: number; name: string }>(sql`select id, name from device`);
  const down = downTimes({
    start,
    end,
    before: before.rows.map((row) => ({ deviceId: row.device_id, type: row.type })),
    changes: changes.rows.map((row) => ({ deviceId: row.device_id, type: row.type, at: new Date(row.at) })),
  });
  const names = new Map(devices.rows.map((row) => [row.id, row.name]));
  const downMs = [...down.values()].reduce((sum, ms) => sum + ms, 0);

  const row = counts.rows[0];
  return {
    day,
    logins: Number(row?.logins ?? 0),
    failedLogins: Number(row?.failed ?? 0),
    changes: Number(row?.changes ?? 0),
    outages: Number(row?.outages ?? 0),
    availability: devices.rows.length > 0 ? 1 - downMs / (devices.rows.length * DAY_MS) : null,
    worst: [...down]
      .filter(([deviceId]) => names.has(deviceId))
      .toSorted((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([deviceId, ms]) => ({ name: names.get(deviceId)!, downMinutes: Math.round(ms / 60_000) })),
    changedDevices: changed.rows.map((entry) => ({ name: entry.name, count: Number(entry.count) })),
  };
}

/**
 * Records yesterday's report as a `daily_report` event, which queues its sending. Once per day: a second run (a retry
 * after the first one's commit) finds the day's event and records nothing.
 *
 * @returns The day reported, or null when it already was.
 */
export async function recordDailyReport({ db, now = new Date() }: { db: Database; now?: Date }) {
  const day = previousTehranDay(now);
  const existing = await db.execute(
    sql`select 1 from event where type = 'daily_report' and data->>'day' = ${day} limit 1`,
  );
  if (existing.rows.length > 0) return null;
  const data = await buildDailyReport({ db, day });
  await db.transaction((tx) => recordEvents({ db: tx, events: [{ type: "daily_report", data }] }));
  return day;
}
