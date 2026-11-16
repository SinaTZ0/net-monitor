import { describe, expect, it } from "vitest";

import { calendarMonth } from "#/lib/calendar-month";
import { deviceAvailability, outageIntervals } from "#/orpc/availability/availability";

/*===== Availability =====*/
const HOUR = 3_600_000;
const start = new Date("2026-11-15T20:30:00Z"); // 00:00 Tehran on the 16th
const at = (hours: number) => start.getTime() + hours * HOUR;
const dayStarts = [at(0), at(24), at(48)];

describe("deviceAvailability", () => {
  it("counts only watched time: an outage over midnight splits across days, and the future isn't up", () => {
    const outages = outageIntervals({
      start: new Date(at(0)),
      end: new Date(at(48)),
      before: [],
      changes: [
        { deviceId: 1, type: "device_down", at: new Date(at(23)) },
        { deviceId: 1, type: "device_up", at: new Date(at(25)) },
      ],
    }).get(1)!;
    // The second day is half over.
    const result = deviceAvailability({ outages, dayStarts, watchedFrom: at(0), now: at(36) });
    expect(result.daily).toEqual([1 - 1 / 24, 1 - 1 / 12]);
    expect(result.availability).toBeCloseTo(1 - 2 / 36);
    expect(result).toMatchObject({ downMs: 2 * HOUR, outages: 1, longestMs: 2 * HOUR });
  });

  it("leaves the days before a device was added out instead of counting them as up", () => {
    const result = deviceAvailability({ outages: [], dayStarts, watchedFrom: at(30), now: at(48) });
    expect(result.daily).toEqual([null, 1]);
    expect(result.availability).toBe(1);
  });
});

describe("calendarMonth", () => {
  it("is the reader's month: Aban in Persian, November in English", () => {
    const aban = calendarMonth({ day: "2026-11-16", locale: "fa" });
    expect(aban).toMatchObject({ first: "2026-10-23", next: "2026-11-22", previous: "2026-09-23" });
    expect(aban.days).toHaveLength(30);
    expect(calendarMonth({ day: "2026-11-16", locale: "en" })).toMatchObject({
      first: "2026-11-01",
      next: "2026-12-01",
      previous: "2026-10-01",
    });
  });
});
