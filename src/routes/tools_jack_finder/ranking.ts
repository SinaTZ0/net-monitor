import type { JackPortEvent } from "#/orpc/jack/contract";

/*===== Port Ranking =====*/
// PLAN.md 3.12. Someone else's PC switching on or off changes its port once; the person hunting plugs and unplugs the
// jack several times. So ports are ranked by how often their link changed since the hunt started, and the top one is
// called found only when it clearly leads.

/** The top port needs this many changes (unplug, plug, unplug) to count as found. */
export const FOUND_MIN_CHANGES = 3;
/** ...and this many more than the next port, so two busy ports never make a guess. */
export const FOUND_LEAD = 2;

export type PortCandidate = {
  deviceId: number;
  port: string;
  /** Link changes since the start; a repeated line of the same state isn't one. */
  changes: number;
  lastAt: Date;
  lastState: "up" | "down";
};

/**
 * Ranks the ports of a hunt's events, most changes first, then the most recent. Ports `isExcluded` names (trunks) are
 * left out. `found` is the top port once it has `FOUND_MIN_CHANGES` changes and leads the next by `FOUND_LEAD`.
 *
 * @param events Newest first, as `jack.watch` returns them.
 */
export function rankPorts({
  events,
  isExcluded,
}: {
  events: JackPortEvent[];
  isExcluded: (deviceId: number, port: string) => boolean;
}): { candidates: PortCandidate[]; found: PortCandidate | null } {
  const ports = new Map<string, PortCandidate>();

  // Oldest first, so each line is compared with the state its port was in before it.
  for (const entry of events.toReversed()) {
    if (isExcluded(entry.deviceId, entry.port)) continue;
    const key = `${entry.deviceId} ${entry.port}`;
    const known = ports.get(key);
    if (!known) {
      ports.set(key, {
        deviceId: entry.deviceId,
        port: entry.port,
        changes: 1,
        lastAt: entry.at,
        lastState: entry.state,
      });
      continue;
    }
    if (known.lastState !== entry.state) known.changes += 1;
    known.lastAt = entry.at;
    known.lastState = entry.state;
  }

  const candidates = [...ports.values()].toSorted(
    (a, b) => b.changes - a.changes || b.lastAt.getTime() - a.lastAt.getTime(),
  );
  const [top, next] = candidates;
  const found =
    top && top.changes >= FOUND_MIN_CHANGES && top.changes - (next?.changes ?? 0) >= FOUND_LEAD ? top : null;
  return { candidates, found };
}
