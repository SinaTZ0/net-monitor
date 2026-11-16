import { describe, expect, it } from "vitest";

import { nextDeviceState, parentsFirst } from "#/collector/device-state";
import type { DeviceCounters, Transition } from "#/collector/device-state";
import { parseFpingSummary } from "#/collector/ping.server";

/** Feeds one device a run of answers (`1`) and misses (`0`) and returns every transition. */
function run(start: DeviceCounters, pings: string, parentBlocked = false): Transition[] {
  const steps: Transition[] = [];
  let current = start;
  for (const ping of pings) {
    const step = nextDeviceState({ current, answered: ping === "1", parentBlocked });
    steps.push(step);
    current = step.next;
  }
  return steps;
}

const up: DeviceCounters = { state: "up", misses: 0, hits: 5 };
const down: DeviceCounters = { state: "down", misses: 7, hits: 0 };

describe("nextDeviceState", () => {
  it("turns down on the third miss in a row, with one event", () => {
    const steps = run(up, "000");
    expect(steps.map((step) => step.next.state)).toEqual(["up", "up", "down"]);
    expect(steps.map((step) => step.event)).toEqual([null, null, "device_down"]);
  });

  it("ignores misses that an answer interrupts (a flap)", () => {
    const steps = run(up, "00100100");
    expect(steps.every((step) => step.next.state === "up" && step.event === null)).toBe(true);
  });

  it("needs two answers in a row to come back up", () => {
    const steps = run(down, "10110");
    expect(steps.map((step) => step.next.state)).toEqual(["down", "down", "down", "up", "up"]);
    expect(steps.filter((step) => step.event).map((step) => step.event)).toEqual(["device_up"]);
  });

  it("is unreachable, not down, while its parent is down", () => {
    const steps = run(up, "000", true);
    expect(steps.at(-1)).toMatchObject({ next: { state: "unreachable" }, event: "device_unreachable" });
  });

  it("turns down once the parent is back but the device still doesn't answer", () => {
    const unreachable: DeviceCounters = { state: "unreachable", misses: 4, hits: 0 };
    expect(nextDeviceState({ current: unreachable, answered: false, parentBlocked: true }).event).toBeNull();
    expect(nextDeviceState({ current: unreachable, answered: false, parentBlocked: false })).toMatchObject({
      next: { state: "down" },
      event: "device_down",
    });
  });

  it("takes the first answer of a new device as up, without an event", () => {
    const [step] = run({ state: "unknown", misses: 0, hits: 0 }, "1");
    expect(step).toMatchObject({ next: { state: "up" }, event: null });
  });
});

describe("parentsFirst", () => {
  it("orders parents before children, and still lists a loop", () => {
    const order = parentsFirst([
      { id: 3, parentId: 2 },
      { id: 2, parentId: 1 },
      { id: 1, parentId: null },
      { id: 8, parentId: 9 },
      { id: 9, parentId: 8 },
    ]);
    expect(order).toEqual([1, 2, 3, 8, 9]);
  });
});

describe("parseFpingSummary", () => {
  it("reads round-trip times and misses", () => {
    const results = parseFpingSummary("192.168.0.24 : 1.84\n192.168.0.25 : -\nnope: Name or service not known\n");
    expect([...results]).toEqual([
      ["192.168.0.24", 1.84],
      ["192.168.0.25", null],
    ]);
  });
});
