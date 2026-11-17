import { isLoopEpisode, readFlapData } from "#/lib/mac-flap";
import type { FlapMac } from "#/lib/mac-flap";

/*===== Grouping Flaps =====*/
// Pure: the `mac_flap` events of a window → one entry per switch and port pair. A loop is judged per episode, not over
// the window: over a week, ten people docking their laptops on a desk whose Wi-Fi comes in through the same access
// point flap ten MACs between the same two ports, one at a time; a loop flaps them all at once.

export type FlapEventRow = { at: Date; deviceId: number | null; data: Record<string, unknown> };

export type FlapGroup = {
  deviceId: number;
  ports: [string, string];
  loop: boolean;
  peakMacs: number;
  macs: FlapMac[];
  truncated: boolean;
  vlans: number[];
  count: number;
  episodes: number;
  firstAt: Date;
  lastAt: Date;
};

/**
 * Groups the events per switch and port pair, keeping the episodes whose last line is at or after `since` (an episode
 * may have started before the window). Loops come first, then the latest flap first.
 */
export function groupFlaps({ events, since }: { events: FlapEventRow[]; since: Date }): FlapGroup[] {
  const groups = new Map<string, FlapGroup>();
  for (const row of events) {
    const data = readFlapData(row.data);
    if (row.deviceId === null || !data) continue;
    const lastAt = data.lastAt ? new Date(data.lastAt) : row.at;
    if (lastAt < since) continue;
    const key = `${row.deviceId} ${data.ports.join(" ")}`;
    const group = groups.get(key) ?? {
      deviceId: row.deviceId,
      ports: data.ports,
      loop: false,
      peakMacs: 0,
      macs: [],
      truncated: false,
      vlans: [],
      count: 0,
      episodes: 0,
      firstAt: row.at,
      lastAt,
    };
    group.loop ||= isLoopEpisode(data);
    group.peakMacs = Math.max(group.peakMacs, new Set(data.macs.map((entry) => entry.mac)).size);
    group.truncated ||= data.truncated;
    group.count += data.count;
    group.episodes += 1;
    if (row.at < group.firstAt) group.firstAt = row.at;
    if (lastAt > group.lastAt) group.lastAt = lastAt;
    for (const entry of data.macs) {
      const known = group.macs.find((mac) => mac.mac === entry.mac && mac.vlan === entry.vlan);
      if (known) known.count += entry.count;
      else group.macs.push({ ...entry });
      if (!group.vlans.includes(entry.vlan)) group.vlans.push(entry.vlan);
    }
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((group) => ({
      ...group,
      macs: group.macs.toSorted((a, b) => b.count - a.count),
      vlans: group.vlans.toSorted((a, b) => a - b),
    }))
    .toSorted((a, b) => Number(b.loop) - Number(a.loop) || b.lastAt.getTime() - a.lastAt.getTime());
}
