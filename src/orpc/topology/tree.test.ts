import { describe, expect, it } from "vitest";

import type { DriftNeighbor } from "#/orpc/topology/drift";
import { buildNetworkTree } from "#/orpc/topology/tree";
import type { TreeDevice, TreeLink, TreeSpeed } from "#/orpc/topology/tree";

const device = (id: number, name: string, extra: Partial<TreeDevice> = {}): TreeDevice => ({
  id,
  name,
  mgmtIp: `192.168.0.${id}`,
  kind: "switch",
  parentDeviceId: null,
  ...extra,
});

const cdp = (
  deviceId: number,
  localPort: string,
  remote: string,
  remotePort: string,
  remotePlatform = "cisco WS-C2960G-24TC-L",
): DriftNeighbor => ({ deviceId, localPort, remoteDeviceId: remote, remoteIp: null, remotePort, remotePlatform });

const build = ({
  devices,
  neighbors,
  links = [],
  speeds = [],
  ignoredKeys = new Set<string>(),
}: {
  devices: TreeDevice[];
  neighbors: DriftNeighbor[];
  links?: TreeLink[];
  speeds?: TreeSpeed[];
  ignoredKeys?: Set<string>;
}) => buildNetworkTree({ devices, neighbors, links, speeds, ignoredKeys });

const parents = (tree: ReturnType<typeof buildNetworkTree>) =>
  Object.fromEntries(tree.places.map((place) => [place.deviceId, place.parentDeviceId]));

describe("buildNetworkTree", () => {
  it("hangs a chain of switches from the core, and takes a core's upstream device away", () => {
    // The server's case: every switch was given the core by hand, but CDP shows a chain. Core 5 sits under core 1.
    const devices = [
      device(1, "core_4500_1", { kind: "core" }),
      device(2, "s_311", { parentDeviceId: 1 }),
      device(3, "s_312", { parentDeviceId: 1 }),
      device(4, "s_314", { parentDeviceId: 1 }),
      device(5, "b2_core", { kind: "core", parentDeviceId: 1 }),
    ];
    const tree = build({
      devices,
      neighbors: [
        cdp(2, "Gi0/24", "core_4500_1.univ.local", "TenGigabitEthernet1/15"),
        cdp(2, "Gi0/1", "s_312", "Gi0/24"),
        cdp(3, "Gi0/24", "s_311", "Gi0/1"),
        // s_314 isn't polled yet: only s_312 sees it.
        cdp(3, "Gi0/2", "s_314", "Gi0/24"),
        cdp(5, "Te1/1/1", "core_4500_1", "Te1/1/2"),
      ],
    });

    expect(tree.open).toBe(true);
    expect(parents(tree)).toEqual({ 1: null, 2: 1, 3: 2, 4: 3, 5: null });
    expect(tree.places.find((place) => place.deviceId === 2)).toMatchObject({
      hops: 1,
      ports: [{ local: "Gi0/24", remote: "Te1/15" }],
    });
    expect(tree.places.find((place) => place.deviceId === 4)?.ports).toEqual([{ local: "Gi0/24", remote: "Gi0/2" }]);
    expect(tree.changes).toEqual([
      { deviceId: 3, from: 1, to: 2 },
      { deviceId: 4, from: 1, to: 3 },
      { deviceId: 5, from: 1, to: null },
    ]);
  });

  it("picks between two equally near upstream devices by the pair both sides report, then the faster cable", () => {
    const devices = [
      device(1, "core", { kind: "core" }),
      device(2, "s_a"),
      device(3, "s_b"),
      device(4, "s_c"),
      device(5, "s_d"),
    ];
    const toCore = (id: number, name: string) => [
      cdp(id, "Gi0/24", "core", `Gi1/0/${id}`),
      cdp(1, `Gi1/0/${id}`, name, "Gi0/24"),
    ];
    const tree = build({
      devices,
      neighbors: [
        ...toCore(2, "s_a"),
        ...toCore(3, "s_b"),
        ...toCore(5, "s_d"),
        // s_c reports s_b and s_a; only s_b reports s_c back.
        cdp(4, "Gi0/1", "s_a", "Gi0/1"),
        cdp(4, "Gi0/2", "s_b", "Gi0/1"),
        cdp(3, "Gi0/1", "s_c", "Gi0/2"),
        // s_d's own cables to s_a and s_b, both reported both ways: the 10G one wins.
        cdp(5, "Gi0/1", "s_a", "Gi0/2"),
        cdp(2, "Gi0/2", "s_d", "Gi0/1"),
        cdp(5, "Te0/1", "s_b", "Te0/1"),
        cdp(3, "Te0/1", "s_d", "Te0/1"),
      ],
      speeds: [
        { deviceId: 5, ifName: "Gi0/1", speedMbps: 1000 },
        { deviceId: 5, ifName: "Te0/1", speedMbps: 10_000 },
      ],
    });

    expect(parents(tree)).toMatchObject({ 4: 3, 5: 1 });
    expect(tree.places.find((place) => place.deviceId === 4)).toMatchObject({ hops: 2, twoPaths: true });
  });

  it("keeps the gate closed without a core, with a switch that has no route, or an unknown switch next to one", () => {
    const devices = [device(1, "core", { kind: "core" }), device(2, "s_a"), device(3, "s_lost", { parentDeviceId: 2 })];
    const neighbors = [
      cdp(2, "Gi0/24", "core", "Gi1/0/1"),
      cdp(2, "Gi0/5", "SEP001122334455", "Port 1", "Cisco IP Phone 7942"),
      cdp(2, "Gi0/9", "old_switch", "Gi0/24", "cisco WS-C2960-24TT-L"),
    ];
    const tree = build({ devices, neighbors });

    expect(tree.open).toBe(false);
    expect(tree.blockers).toEqual([
      expect.objectContaining({ kind: "unknown_switch", deviceId: 2, localPort: "Gi0/9", name: "old_switch" }),
      { kind: "no_route", deviceId: 3 },
    ]);
    // Pending until the gate opens; s_lost has nothing to change to, so it isn't listed.
    expect(tree.changes).toEqual([{ deviceId: 2, from: null, to: 1 }]);

    // The unknown switch ignored on the topology check, and s_lost seen: open.
    const fixed = build({
      devices,
      neighbors: [...neighbors, cdp(3, "Gi0/24", "s_a", "Gi0/1")],
      ignoredKeys: new Set(["unknown:2:Gi0/9:old_switch"]),
    });
    expect(fixed.open).toBe(true);

    const noCore = build({ devices: [device(2, "s_a")], neighbors: [] });
    expect(noCore.blockers).toEqual([{ kind: "no_core" }, { kind: "no_route", deviceId: 2 }]);
  });

  it("hangs an access point from its link's switch, and another device behind a hub from the hub", () => {
    const devices = [
      device(1, "core", { kind: "core" }),
      device(2, "s_a"),
      device(3, "ap_1", { kind: "other" }),
      device(4, "hub", { kind: "other" }),
      device(5, "printer", { kind: "other", parentDeviceId: 2 }),
      device(6, "loose", { kind: "other", parentDeviceId: 2 }),
    ];
    const tree = build({
      devices,
      neighbors: [cdp(2, "Gi0/24", "core", "Gi1/0/1"), cdp(1, "Gi1/0/1", "s_a", "Gi0/24")],
      links: [
        { aDeviceId: 3, aPort: "eth0", bDeviceId: 2, bPort: "Gi0/16" },
        { aDeviceId: 4, aPort: "1", bDeviceId: 2, bPort: "Gi0/10" },
        { aDeviceId: 5, aPort: "eth0", bDeviceId: 4, bPort: "3" },
      ],
    });

    expect(parents(tree)).toMatchObject({ 3: 2, 4: 2, 5: 4, 6: null });
    expect(tree.places.find((place) => place.deviceId === 3)?.ports).toEqual([{ local: "eth0", remote: "Gi0/16" }]);
  });
});
