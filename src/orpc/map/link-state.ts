import type { LinkState } from "#/lib/network-constants";

/*===== Link State =====*/
// A link's own state from its two ports (PLAN.md 3.7), apart from its switches' states: a cable pulled between two
// switches that are both up shows only here. Either end's port is enough: when a switch loses power, the port facing
// it on the switch above goes down, though the switch itself can no longer say so.

export type LinkPortReading = {
  /** `ifOperStatus` by name (`up`, `down`, `notPresent`, ...); null before the poller read it. */
  operStatus: string | null;
  lastUpAt: Date | null;
  /** Whether its switch answered SNMP lately: a status from before it stopped says nothing about now. */
  fresh: boolean;
};

/**
 * Decides a link's state from its ends' port readings. A port that isn't up wins over one that is (one side
 * err-disabled still breaks the link); of those, one that was up before makes the link `down`, since the latest time
 * either was seen up.
 */
export function linkState(ends: LinkPortReading[]): { state: LinkState; downSince: Date | null } {
  const known = ends.filter((end) => end.fresh && end.operStatus !== null);
  const notUp = known.filter((end) => end.operStatus !== "up");
  const lastUp = notUp.flatMap((end) => (end.lastUpAt ? [end.lastUpAt.getTime()] : []));
  if (lastUp.length > 0) return { state: "down", downSince: new Date(Math.max(...lastUp)) };
  if (notUp.length > 0) return { state: "not-connected", downSince: null };
  return { state: known.length > 0 ? "up" : "unknown", downSince: null };
}
