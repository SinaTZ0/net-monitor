import { describe, expect, it } from "vitest";

import { findConflicts } from "#/orpc/conflict/flips";
import type { ArpChangeRow } from "#/orpc/conflict/flips";

/*===== The Flip-Flop Rule =====*/

const A = "f8bc.1200.00aa";
const B = "b8ca.3a00.00bb";
const C = "3024.a900.00cc";
const IP = "10.20.8.15";

const at = (minute: number) => new Date(Date.UTC(2026, 10, 18, 8, minute));
/** A read at `minute` found `to` where the read 5 minutes before found `from`. */
const change = (minute: number, from: string, to: string, ip = IP): ArpChangeRow => ({
  deviceId: 1,
  ip,
  fromMac: from,
  toMac: to,
  fromSeenAt: at(minute - 5),
  at: at(minute),
});
const since = at(0);

describe("findConflicts", () => {
  it("doesn't count a single change: a machine replaced or a lease moved", () => {
    expect(findConflicts({ changes: [change(10, A, B)], since })).toEqual([]);
    // A lease passed along: no MAC comes back.
    expect(findConflicts({ changes: [change(10, A, B), change(20, B, C)], since })).toEqual([]);
  });

  it("counts a MAC taking its IP back within the hour, with every MAC and how often it took the IP", () => {
    const found = findConflicts({ changes: [change(20, B, A), change(10, A, B), change(30, A, B)], since });
    expect(found).toEqual([
      {
        deviceId: 1,
        ip: IP,
        macs: [
          { mac: B, takes: 2 },
          { mac: A, takes: 1 },
        ],
        changes: 3,
        firstAt: at(10),
        lastAt: at(30),
      },
    ]);
  });

  it("doesn't count a MAC back days later, and leaves out a conflict that ended before the window", () => {
    const days = (day: number): ArpChangeRow => ({
      ...change(0, B, A),
      fromSeenAt: new Date(at(0).getTime() + (day - 1) * 86_400_000),
      at: new Date(at(0).getTime() + day * 86_400_000),
    });
    expect(findConflicts({ changes: [change(10, A, B), days(3)], since })).toEqual([]);
    expect(findConflicts({ changes: [change(10, A, B), change(15, B, A)], since: at(30) })).toEqual([]);
  });
});
