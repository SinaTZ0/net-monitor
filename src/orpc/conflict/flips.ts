/*===== IP Conflicts: the Flip-Flop Rule =====*/
// Two machines with one IP (PLAN.md 3.12, item 4) make the core's ARP entry for it flip between their MACs, each time
// one of them speaks: A → B → A, minutes apart. A single change (A → B) is something else: a machine replaced, or a DHCP
// lease handed to another machine. So a conflict is a MAC taking the IP back soon after losing it.

/** A MAC that takes its IP back within this long of last having it makes the IP a conflict. */
export const CONFLICT_RETURN_MINUTES = 60;
/** A conflict whose last flip is this recent is going on now: listed first, in the warning tone. */
export const CONFLICT_ACTIVE_MINUTES = 60;

const RETURN_MS = CONFLICT_RETURN_MINUTES * 60_000;

/** One `arp_change` row: the IP's MAC on one core went from `fromMac` (last seen at `fromSeenAt`) to `toMac` at `at`. */
export type ArpChangeRow = {
  deviceId: number;
  ip: string;
  fromMac: string;
  toMac: string;
  fromSeenAt: Date;
  at: Date;
};

export type FoundConflict = {
  /** The core whose ARP table flipped. */
  deviceId: number;
  ip: string;
  /** Each MAC of the flips and how often it took the IP, the most first. */
  macs: { mac: string; takes: number }[];
  /** Changes in the flipping episodes. */
  changes: number;
  firstAt: Date;
  lastAt: Date;
};

/**
 * The IPs whose MAC flip-flopped, per core: their changes are cut into episodes (changes at most
 * `CONFLICT_RETURN_MINUTES` apart), and an episode is a conflict when a MAC in it took the IP back within
 * `CONFLICT_RETURN_MINUTES` of last having it. Episodes without a return (a single change, a lease passed along A → B →
 * C) don't count. Only conflicts flipping at or after `since` are returned, newest last flip first.
 *
 * @param changes Any order; pass the ones from `CONFLICT_RETURN_MINUTES` before `since` too, so an episode that started
 *   just before the window is whole.
 */
export function findConflicts({ changes, since }: { changes: ArpChangeRow[]; since: Date }): FoundConflict[] {
  const byIp = new Map<string, ArpChangeRow[]>();
  for (const change of changes) {
    const key = `${change.deviceId} ${change.ip}`;
    byIp.set(key, [...(byIp.get(key) ?? []), change]);
  }

  const found: FoundConflict[] = [];
  for (const list of byIp.values()) {
    const sorted = list.toSorted((a, b) => a.at.getTime() - b.at.getTime());
    const flipping = episodesOf(sorted).filter(hasReturn).flat();
    const last = flipping.at(-1);
    if (!last || last.at < since) continue;

    const takes = new Map<string, number>();
    for (const change of flipping) {
      if (!takes.has(change.fromMac)) takes.set(change.fromMac, 0);
      takes.set(change.toMac, (takes.get(change.toMac) ?? 0) + 1);
    }
    found.push({
      deviceId: last.deviceId,
      ip: last.ip,
      macs: [...takes]
        .map(([mac, count]) => ({ mac, takes: count }))
        .toSorted((a, b) => b.takes - a.takes || a.mac.localeCompare(b.mac)),
      changes: flipping.length,
      firstAt: flipping[0].at,
      lastAt: last.at,
    });
  }
  return found.toSorted((a, b) => b.lastAt.getTime() - a.lastAt.getTime() || a.ip.localeCompare(b.ip));
}

/** Changes in time order cut where two are more than `CONFLICT_RETURN_MINUTES` apart. */
function episodesOf(sorted: ArpChangeRow[]): ArpChangeRow[][] {
  const episodes: ArpChangeRow[][] = [];
  for (const change of sorted) {
    const current = episodes.at(-1);
    const previous = current?.at(-1);
    if (current && previous && change.at.getTime() - previous.at.getTime() <= RETURN_MS) current.push(change);
    else episodes.push([change]);
  }
  return episodes;
}

/** Some MAC in the episode took the IP back within `CONFLICT_RETURN_MINUTES` of last having it. */
function hasReturn(episode: ArpChangeRow[]): boolean {
  const lastHad = new Map<string, number>();
  for (const change of episode) {
    lastHad.set(change.fromMac, change.fromSeenAt.getTime());
    const before = lastHad.get(change.toMac);
    if (before !== undefined && change.at.getTime() - before <= RETURN_MS) return true;
  }
  return false;
}
