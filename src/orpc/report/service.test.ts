import { describe, expect, it } from "vitest";

import { downTimes, previousTehranDay } from "#/orpc/report/service";

/*===== Daily Report =====*/
const start = new Date("2026-11-15T20:30:00Z"); // 00:00 Tehran on the 16th
const end = new Date(start.getTime() + 86_400_000);
const at = (hours: number) => new Date(start.getTime() + hours * 3_600_000);

describe("downTimes", () => {
  it("counts an outage carried in from the day before, one inside the day, and one still open at its end", () => {
    const down = downTimes({
      start,
      end,
      before: [{ deviceId: 1, type: "device_down" }],
      changes: [
        { deviceId: 1, type: "device_up", at: at(1) },
        { deviceId: 2, type: "device_down", at: at(10) },
        { deviceId: 2, type: "device_up", at: at(10.5) },
        { deviceId: 3, type: "device_down", at: at(22) },
      ],
    });
    expect(Object.fromEntries(down)).toEqual({ 1: 3_600_000, 2: 1_800_000, 3: 7_200_000 });
  });
});

describe("previousTehranDay", () => {
  it("is yesterday in Tehran, even when UTC is still on the day before", () => {
    // 08:00 Tehran on the 16th is 04:30 UTC: the report covers the 15th.
    expect(previousTehranDay(new Date("2026-11-16T04:30:00Z"))).toBe("2026-11-15");
    // 01:00 Tehran on the 16th is still the 15th in UTC.
    expect(previousTehranDay(new Date("2026-11-15T21:30:00Z"))).toBe("2026-11-15");
  });
});
