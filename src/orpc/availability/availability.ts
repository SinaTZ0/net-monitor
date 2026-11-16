/*===== Availability =====*/
// How long each device was up over a range (PLAN.md 8: availability per device per month), from its `device_down` and
// `device_up` events, the same events the daily report counts. Only a device's own outages count: while a switch
// toward the core is down, the ones behind it are `unreachable`, not down. Pure, so the arithmetic is tested.

export type StateChange = { deviceId: number; type: string; at: Date };

/** One outage inside the range: from its down (or the range's start) to its up (or the range's end). */
export type Outage = { from: number; to: number };

/**
 * Each device's outages inside [start, end), oldest first, from the state each was in at `start` and the changes inside
 * the range. A second `device_down` while down, or a `device_up` while up, changes nothing.
 */
export function outageIntervals({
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
  changes: StateChange[];
}): Map<number, Outage[]> {
  const downSince = new Map<number, number>();
  for (const row of before) if (row.type === "device_down") downSince.set(row.deviceId, start.getTime());
  const outages = new Map<number, Outage[]>();
  const add = (deviceId: number, outage: Outage) => outages.set(deviceId, [...(outages.get(deviceId) ?? []), outage]);
  for (const change of changes) {
    const since = downSince.get(change.deviceId);
    if (change.type === "device_down" && since === undefined) downSince.set(change.deviceId, change.at.getTime());
    if (change.type === "device_up" && since !== undefined) {
      add(change.deviceId, { from: since, to: change.at.getTime() });
      downSince.delete(change.deviceId);
    }
  }
  for (const [deviceId, since] of downSince) add(deviceId, { from: since, to: end.getTime() });
  return outages;
}

/** How much of [from, to) the outages cover, in ms. */
export function overlapMs({ outages, from, to }: { outages: Outage[]; from: number; to: number }): number {
  return outages.reduce((sum, outage) => sum + Math.max(0, Math.min(outage.to, to) - Math.max(outage.from, from)), 0);
}

export type DeviceAvailability = {
  /** The share of the watched time it was up, 0–1; null when none of the range was watched. */
  availability: number | null;
  downMs: number;
  /** Outages that touch the range, one carried in from before it included. */
  outages: number;
  longestMs: number;
  /** Per day, the same share; null for a day not watched at all (before the device was added, or still to come). */
  daily: (number | null)[];
};

/**
 * One device over a range of days. Time counts only once the device was in the database (`watchedFrom`) and only up
 * to `now`, so a device added mid-month, or the month still running, isn't counted as up for the rest.
 *
 * @param dayStarts Each day's start, followed by the end of the last day.
 */
export function deviceAvailability({
  outages,
  dayStarts,
  watchedFrom,
  now,
}: {
  outages: Outage[];
  dayStarts: number[];
  watchedFrom: number;
  now: number;
}): DeviceAvailability {
  const share = (from: number, to: number) => {
    const start = Math.max(from, watchedFrom);
    const end = Math.min(to, now);
    if (end <= start) return null;
    return 1 - overlapMs({ outages, from: start, to: end }) / (end - start);
  };
  const daily = dayStarts.slice(0, -1).map((dayStart, index) => share(dayStart, dayStarts[index + 1]));
  const rangeStart = dayStarts[0];
  const rangeEnd = Math.min(dayStarts.at(-1) ?? rangeStart, now);
  return {
    availability: share(rangeStart, dayStarts.at(-1) ?? rangeStart),
    downMs: overlapMs({ outages, from: Math.max(rangeStart, watchedFrom), to: rangeEnd }),
    outages: outages.filter((outage) => outage.to > rangeStart && outage.from < rangeEnd).length,
    longestMs: outages.reduce((longest, outage) => Math.max(longest, outage.to - outage.from), 0),
    daily,
  };
}
