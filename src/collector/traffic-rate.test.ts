import { describe, expect, it } from "vitest";

import { trafficRate } from "#/collector/traffic-rate";
import type { CounterReading } from "#/collector/traffic-rate";

const INTERVAL_MS = 30_000;

const first: CounterReading = {
  at: 1_000_000,
  uptimeTicks: 500_000,
  inOctets: 10_000_000n,
  outOctets: 50_000_000n,
  inErrors: 4,
  outErrors: 0,
};

/** The reading `seconds` later by the switch's clock, with `inBytes`/`outBytes` more on the counters. */
function after(
  seconds: number,
  inBytes: bigint,
  outBytes: bigint,
  extra: Partial<CounterReading> = {},
): CounterReading {
  return {
    ...first,
    at: first.at + seconds * 1000,
    uptimeTicks: first.uptimeTicks! + seconds * 100,
    inOctets: first.inOctets + inBytes,
    outOctets: first.outOctets + outBytes,
    ...extra,
  };
}

describe("trafficRate", () => {
  it("turns octet deltas into bits per second over the switch's own time", () => {
    // The answer arrived 2 s late by the wall clock; the switch's uptime says 30 s passed.
    const current = { ...after(30, 3_750_000n, 37_500_000n), at: first.at + 32_000, inErrors: 7 };
    expect(trafficRate({ previous: first, current, intervalMs: INTERVAL_MS })).toEqual({
      ok: true,
      rate: { inBps: 1_000_000, outBps: 10_000_000, inErr: 3, outErr: 0, seconds: 30 },
    });
  });

  it("drops the reading after a reboot instead of showing a negative or huge rate", () => {
    const current = after(30, 0n, 0n, { uptimeTicks: 3000, inOctets: 12_000n, outOctets: 9_000n });
    expect(trafficRate({ previous: first, current, intervalMs: INTERVAL_MS })).toEqual({ ok: false, reason: "reboot" });
  });

  it("counts a wrap of the 497-day uptime as time passing", () => {
    const previous = { ...first, uptimeTicks: 2 ** 32 - 1000 };
    const current = after(30, 3_750_000n, 0n, { uptimeTicks: 2000 });
    const result = trafficRate({ previous, current, intervalMs: INTERVAL_MS });
    expect(result).toMatchObject({ ok: true, rate: { inBps: 1_000_000, seconds: 30 } });
  });

  it("drops counters that went back without a reboot (cleared counters)", () => {
    const current = after(30, -1n, 1000n);
    expect(trafficRate({ previous: first, current, intervalMs: INTERVAL_MS })).toEqual({
      ok: false,
      reason: "backwards",
    });
  });

  it("drops a reading more than three intervals after the last one", () => {
    const current = after(91, 1000n, 1000n);
    expect(trafficRate({ previous: first, current, intervalMs: INTERVAL_MS })).toEqual({ ok: false, reason: "gap" });
  });

  it("falls back to the wall clock when the switch sent no uptime", () => {
    const previous = { ...first, uptimeTicks: null };
    const current = after(10, 1_250_000n, 0n, { uptimeTicks: null });
    expect(trafficRate({ previous, current, intervalMs: INTERVAL_MS })).toMatchObject({
      ok: true,
      rate: { inBps: 1_000_000, seconds: 10 },
    });
  });
});
