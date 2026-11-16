/*===== Traffic Rates =====*/
// Pure: one port's rates from two readings of its counters (PLAN.md 3.4). Rate = Δoctets × 8 / Δt, where Δt comes from
// the switch's own `sysUpTime` (hundredths of a second) when both readings have it, so the time a request spent in
// queues doesn't show up as jitter. Readings that can't give a true rate are dropped, never guessed at.

/** `sysUpTime` is a 32-bit TimeTicks: it wraps after 2^32 hundredths of a second, about 497 days. */
const UPTIME_WRAP = 2 ** 32;
/** A gap longer than this many poll intervals (a missed poll, a collector restart) averages too much to show. */
const MAX_GAP_INTERVALS = 3;

/** One reading of one port. */
export type CounterReading = {
  /** When the answer arrived, in milliseconds (wall clock). */
  at: number;
  /** The switch's `sysUpTime` in the same answer, when it sent one. */
  uptimeTicks: number | null;
  inOctets: bigint;
  outOctets: bigint;
  /** `ifInErrors` / `ifOutErrors` (32-bit counters), when read. */
  inErrors: number | null;
  outErrors: number | null;
};

export type TrafficRate = {
  inBps: number;
  outBps: number;
  /** Errors since the previous reading; null when unknown or when the counter wrapped. */
  inErr: number | null;
  outErr: number | null;
  /** The seconds the rate is averaged over. */
  seconds: number;
};

/**
 * Why a pair of readings gives no rate: `reboot` (the uptime went back, so the counters started again from zero),
 * `backwards` (a counter went back without a reboot: `clear counters`, or an ifIndex now naming another port), `gap`
 * (too long since the last reading), `stale` (no time passed: the switch answered from a cache).
 */
export type DiscardReason = "reboot" | "backwards" | "gap" | "stale";

export type RateResult = { ok: true; rate: TrafficRate } | { ok: false; reason: DiscardReason };

/** Seconds between two readings: by uptime when both have it (a wrap counts as time passing), else by wall clock. */
function elapsedSeconds(previous: CounterReading, current: CounterReading): number | "reboot" {
  if (previous.uptimeTicks === null || current.uptimeTicks === null) return (current.at - previous.at) / 1000;
  let ticks = current.uptimeTicks - previous.uptimeTicks;
  if (ticks < 0) {
    // Close to the top and small again: a wrap, not a reboot. Anything else that went back is a restart.
    const wrapped = ticks + UPTIME_WRAP;
    const wallTicks = (current.at - previous.at) / 10;
    if (Math.abs(wrapped - wallTicks) > wallTicks) return "reboot";
    ticks = wrapped;
  }
  return ticks / 100;
}

/** Errors since the previous reading, or null when unknown or wrapped (a 32-bit error counter rarely does). */
function errorDelta(previous: number | null, current: number | null): number | null {
  if (previous === null || current === null || current < previous) return null;
  return current - previous;
}

/**
 * The rates between two readings of the same port.
 *
 * @param intervalMs How often the port is polled; a reading more than three intervals after the previous one is a gap.
 */
export function trafficRate({
  previous,
  current,
  intervalMs,
}: {
  previous: CounterReading;
  current: CounterReading;
  intervalMs: number;
}): RateResult {
  const seconds = elapsedSeconds(previous, current);
  if (seconds === "reboot") return { ok: false, reason: "reboot" };
  if (seconds <= 0) return { ok: false, reason: "stale" };
  if (seconds > (MAX_GAP_INTERVALS * intervalMs) / 1000) return { ok: false, reason: "gap" };

  // A 64-bit counter never wraps in practice (a 10G port takes 470 years), so going back means it was reset.
  const inOctets = current.inOctets - previous.inOctets;
  const outOctets = current.outOctets - previous.outOctets;
  if (inOctets < 0n || outOctets < 0n) return { ok: false, reason: "backwards" };

  return {
    ok: true,
    rate: {
      inBps: Math.round(Number(inOctets * 8n) / seconds),
      outBps: Math.round(Number(outOctets * 8n) / seconds),
      inErr: errorDelta(previous.inErrors, current.inErrors),
      outErr: errorDelta(previous.outErrors, current.outErrors),
      seconds,
    },
  };
}
