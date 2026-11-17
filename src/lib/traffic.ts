import { formatNumber } from "#/lib/locale";
import type { LinkSide } from "#/lib/network-constants";
import { m } from "#/paraglide/messages";

/*===== Traffic =====*/
// Browser-safe helpers for link and port traffic (PLAN.md 3.4, 3.7): which way is down, how full a link is, and how a
// rate reads.

/** The time ranges a traffic chart offers. Up to a day reads the raw samples; longer reads the 5-minute rollup. */
export const TRAFFIC_RANGES = ["1h", "24h", "7d", "30d"] as const;
export type TrafficRange = (typeof TRAFFIC_RANGES)[number];

/*------ Direction ------*/
/**
 * A link's rates as down (away from the core) and up (toward it), from the port they were read on. Links are stored
 * with the end away from the core as `a` (the topology file's convention): what leaves `a` goes up.
 */
export function linkDirections({
  measureSide,
  inBps,
  outBps,
}: {
  measureSide: LinkSide;
  inBps: number;
  outBps: number;
}): { downBps: number; upBps: number } {
  return measureSide === "a" ? { downBps: inBps, upBps: outBps } : { downBps: outBps, upBps: inBps };
}

/*------ Utilisation ------*/
/**
 * How full a link is (PLAN.md 3.7: under 50% green, under 75% amber, else red). A line takes its busier direction's
 * level; each rate on its label takes its own.
 */
export const UTILISATION_LEVELS = ["low", "medium", "high"] as const;
export type UtilisationLevel = (typeof UTILISATION_LEVELS)[number];

export function utilisation({ bps, speedMbps }: { bps: number; speedMbps: number | null }): number | null {
  return speedMbps ? bps / (speedMbps * 1e6) : null;
}

export function utilisationLevel(share: number): UtilisationLevel {
  if (share < 0.5) return "low";
  if (share < 0.75) return "medium";
  return "high";
}

/*------ Reading a Rate ------*/
/** `120 Mb/s`, `1.2 Gb/s`, `850 kb/s`: three significant digits at most, in the page's language. */
export function formatBitRate(bps: number): string {
  const [value, unit] =
    bps >= 1e9
      ? [bps / 1e9, m.traffic_unit_gbps()]
      : bps >= 1e6
        ? [bps / 1e6, m.traffic_unit_mbps()]
        : [bps / 1e3, m.traffic_unit_kbps()];
  return `${formatNumber(value, { maximumSignificantDigits: value >= 100 ? 3 : 2 })} ${unit}`;
}

/** `120M`: the short form for an edge's label, where every pixel counts. */
export function formatBitRateShort(bps: number): string {
  const [value, suffix] = bps >= 1e9 ? [bps / 1e9, "G"] : bps >= 1e6 ? [bps / 1e6, "M"] : [bps / 1e3, "k"];
  return `${formatNumber(value, { maximumSignificantDigits: value >= 100 ? 3 : 2 })}${suffix}`;
}
