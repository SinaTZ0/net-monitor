import type { Database } from "#/db/client.server";
import { addDays } from "#/lib/calendar-month";
import type { DeviceKind } from "#/lib/network-constants";
import { deviceAvailability, outageIntervals } from "#/orpc/availability/availability";
import type { AvailabilityReport } from "#/orpc/availability/contract";
import { findStateChanges, findStatesBefore, findWatchedDevices } from "#/orpc/availability/repository";
import { tehranDayStart } from "#/orpc/event/repository";

/*===== Availability Report =====*/
/**
 * Every device's availability over the Tehran days [from, to), worst first. Time before a device was added, and after
 * `now`, isn't counted either way.
 */
export async function readAvailability({
  db,
  from,
  to,
  now = new Date(),
}: {
  db: Database;
  from: string;
  to: string;
  now?: Date;
}): Promise<AvailabilityReport> {
  const days: string[] = [];
  for (let day = from; day < to; day = addDays(day, 1)) days.push(day);
  const dayStarts = [...days, to].map((day) => tehranDayStart(day).getTime());
  const start = tehranDayStart(from);
  const end = tehranDayStart(to);

  const [devices, before, changes] = await Promise.all([
    findWatchedDevices({ db }),
    findStatesBefore({ db, start }),
    findStateChanges({ db, start, end }),
  ]);
  const outages = outageIntervals({ start, end, before, changes });

  /*------ Per Device ------*/
  const rows = devices.map((entry) => ({
    id: entry.id,
    name: entry.name,
    kind: entry.kind as DeviceKind,
    buildingName: entry.buildingName,
    ...deviceAvailability({
      outages: outages.get(entry.id) ?? [],
      dayStarts,
      watchedFrom: entry.createdAt.getTime(),
      now: now.getTime(),
    }),
  }));
  // Worst first; the devices never watched in the range last.
  rows.sort((a, b) => (a.availability ?? 2) - (b.availability ?? 2) || b.downMs - a.downMs);

  /*------ Overall ------*/
  // Device-time: each device weighs by how long it was watched, so one added yesterday counts for a day.
  let watchedMs = 0;
  for (const entry of devices) {
    watchedMs += Math.max(
      0,
      Math.min(end.getTime(), now.getTime()) - Math.max(start.getTime(), entry.createdAt.getTime()),
    );
  }
  const downMs = rows.reduce((sum, row) => sum + row.downMs, 0);
  return {
    overall: watchedMs > 0 ? 1 - downMs / watchedMs : null,
    downMs,
    outages: rows.reduce((sum, row) => sum + row.outages, 0),
    devices: rows,
  };
}
