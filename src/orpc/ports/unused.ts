import type { PortConfig } from "#/orpc/jack/port-config";

/*===== Unused Ports: the Rule =====*/
// Which access ports of a switch have been unused for a month (PLAN.md 3.12, item 5), from what the poller keeps per
// port: its state now and `lastUpAt`, the last poll that read it up. Pure, so the rule is tested without a database.
//
// - Only access ports count: physical ports that aren't trunks, port-channel members, a link on the map, or an empty
//   module slot (`notPresent`). A port shut down by hand is listed apart, not as unused.
// - A port is unused when it was last up `UNUSED_AFTER_DAYS` ago or more. One never seen up counts only once the
//   monitor has watched the switch that long: before that, "never up" may only mean "not plugged in this week".

export const UNUSED_AFTER_DAYS = 30;

const DAY_MS = 86_400_000;

/** Short names of physical Ethernet ports (`Fa0/1`, `Gi1/0/12`, `Te1/1/1`…); not `Po`, `Vl`, `Lo`, `Nu`. */
const PHYSICAL_PORT = /^(Fa|Gi|Te|Tw|Fi|Hu|Et)\d/;

export type PolledPort = {
  /** Short name (`Gi0/7`). */
  port: string;
  operStatus: string | null;
  lastUpAt: Date | null;
};

export type PortVerdict =
  /** Not an access port: left out entirely. */
  | "skipped"
  | "shutdown"
  | "in-use"
  | "unused"
  /** Never seen up, but the switch hasn't been watched long enough to say. */
  | "too-soon";

/**
 * What one port of a switch is, for the unused list.
 *
 * @param watchedSince When the monitor started watching the switch (its added time).
 * @param skipped Ports that are links on the map (both ends, and port-channel members).
 */
export function judgePort({
  entry,
  config,
  skipped,
  watchedSince,
  now,
}: {
  entry: PolledPort;
  config: PortConfig | null;
  skipped: Set<string>;
  watchedSince: Date;
  now: Date;
}): PortVerdict {
  if (!PHYSICAL_PORT.test(entry.port) || skipped.has(entry.port) || entry.operStatus === "notPresent") {
    return "skipped";
  }
  if (config?.trunkPorts.includes(entry.port) || config?.channelPorts.includes(entry.port)) return "skipped";
  if (config?.shutdownPorts.includes(entry.port)) return "shutdown";
  if (entry.operStatus === "up") return "in-use";

  const threshold = now.getTime() - UNUSED_AFTER_DAYS * DAY_MS;
  if (entry.lastUpAt) return entry.lastUpAt.getTime() <= threshold ? "unused" : "in-use";
  return watchedSince.getTime() <= threshold ? "unused" : "too-soon";
}

/** Whole days between two moments, rounded down. */
export function daysBetween({ from, to }: { from: Date; to: Date }): number {
  return Math.max(0, Math.floor((to.getTime() - from.getTime()) / DAY_MS));
}

/** `Gi0/2` before `Gi0/10`, and `Gi1/0/1` after every `Gi0/…`. */
export function comparePorts(a: string, b: string): number {
  return a.localeCompare(b, "en", { numeric: true });
}
