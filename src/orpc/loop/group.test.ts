import { describe, expect, it } from "vitest";

import { addFlapLine, startFlap } from "#/lib/mac-flap";
import type { MacFlapData } from "#/lib/mac-flap";
import { groupFlaps } from "#/orpc/loop/group";

/*===== Grouping Flaps =====*/

const since = new Date("2026-11-18T00:00:00Z");
const hour = (h: number) => new Date(since.getTime() + h * 3_600_000);

/** One episode of these MACs flapping between two ports, one line each. */
function episode({ macs, ports = ["Gi0/5", "Gi0/7"], at }: { macs: string[]; ports?: [string, string]; at: Date }) {
  let data: MacFlapData = startFlap({ mac: macs[0], vlan: 10, ports, at });
  for (const mac of macs.slice(1)) data = addFlapLine({ data, mac, vlan: 10, at });
  return data;
}

const mac = (n: number) => `0000.0000.${String(n).padStart(4, "0")}`;

describe("groupFlaps", () => {
  it("puts a loop first, and doesn't call a week of single moves on one port pair a loop", () => {
    const groups = groupFlaps({
      since,
      events: [
        // Ten laptops, one at a time over the day, between the same two ports: still machines moving.
        ...Array.from({ length: 10 }, (_, n) => ({
          at: hour(n + 1),
          deviceId: 1,
          data: episode({ macs: [mac(n)], ports: ["Gi0/7", "Gi0/24"], at: hour(n + 1) }),
        })),
        // Eight MACs at once on another switch: a loop, even though it is older.
        { at: hour(0.5), deviceId: 2, data: episode({ macs: [1, 2, 3, 4, 5, 6, 7, 8].map(mac), at: hour(0.5) }) },
      ],
    });
    expect(groups.map((group) => [group.deviceId, group.loop, group.peakMacs])).toEqual([
      [2, true, 8],
      [1, false, 1],
    ]);
    expect(groups[1]).toMatchObject({ episodes: 10, macs: expect.any(Array), ports: ["Gi0/7", "Gi0/24"] });
    expect(groups[1].macs).toHaveLength(10);
  });

  it("keeps an episode that started before the window but went on into it", () => {
    const old = episode({ macs: [mac(1)], at: hour(-0.5) });
    const groups = groupFlaps({
      since,
      events: [
        { at: hour(-0.5), deviceId: 1, data: { ...old, lastAt: hour(0.1).toISOString() } },
        { at: hour(-3), deviceId: 1, data: episode({ macs: [mac(2)], ports: ["Gi0/1", "Gi0/2"], at: hour(-3) }) },
      ],
    });
    expect(groups).toHaveLength(1);
    expect(groups[0].ports).toEqual(["Gi0/5", "Gi0/7"]);
  });
});
