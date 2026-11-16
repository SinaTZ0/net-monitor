import { describe, expect, it } from "vitest";

import { findTopologyDrift } from "#/orpc/topology/drift";
import type { DriftDevice, DriftLink, DriftNeighbor } from "#/orpc/topology/drift";

const device = (id: number, name: string, extra: Partial<DriftDevice> = {}): DriftDevice => ({
  id,
  name,
  mgmtIp: `192.168.0.${id}`,
  kind: "switch",
  snmpEnabled: true,
  parentDeviceId: 1,
  ...extra,
});

const devices = [
  device(1, "core", { kind: "core", parentDeviceId: null }),
  device(2, "s_111"),
  device(3, "s_013"),
  device(4, "s_412", { parentDeviceId: 2 }),
];

const links: DriftLink[] = [
  { id: 10, aDeviceId: 2, aPort: "Gi0/24", bDeviceId: 1, bPort: "Gi1/0/15", members: null },
  {
    id: 11,
    aDeviceId: 3,
    aPort: "Po1",
    bDeviceId: 1,
    bPort: "Po6",
    members: { a: ["Gi0/23", "Gi0/24"], b: ["Gi1/0/3", "Gi1/0/4"] },
  },
];

const cdp = (deviceId: number, localPort: string, remote: string, remotePort: string): DriftNeighbor => ({
  deviceId,
  localPort,
  remoteDeviceId: remote,
  remoteIp: null,
  remotePort,
  remotePlatform: "cisco WS-C2960G-24TC-L",
});

describe("findTopologyDrift", () => {
  it("proposes moving a link's port once, when both ends report the other port", () => {
    const findings = findTopologyDrift({
      devices,
      links,
      neighbors: [
        cdp(2, "Gi0/24", "core.univ.local", "GigabitEthernet1/0/16"),
        cdp(1, "Gi1/0/16", "s_111", "GigabitEthernet0/24"),
      ],
    });
    expect(findings).toEqual([
      expect.objectContaining({
        kind: "port",
        change: {
          kind: "move_port",
          linkId: 10,
          side: "b",
          device: { id: 1, name: "core" },
          from: "Gi1/0/15",
          to: "Gi1/0/16",
        },
      }),
    ]);
  });

  it("accepts a bundle's member ports as the bundle's link", () => {
    const findings = findTopologyDrift({
      devices,
      links,
      neighbors: [cdp(3, "Gi0/23", "core", "GigabitEthernet1/0/3"), cdp(1, "Gi1/0/4", "s_013", "GigabitEthernet0/24")],
    });
    expect(findings).toEqual([]);
  });

  it("reports an unknown neighbour, a known one without a link, and a link nobody confirms", () => {
    const findings = findTopologyDrift({
      devices,
      links,
      neighbors: [
        cdp(2, "Gi0/10", "SEP0023AB12CD34", "Port 1"),
        cdp(2, "Gi0/20", "s_412", "GigabitEthernet0/23"),
        cdp(1, "Gi1/0/3", "s_013", "GigabitEthernet0/23"),
        cdp(3, "Gi0/23", "core", "GigabitEthernet1/0/3"),
      ],
    });
    expect(findings.map((finding) => [finding.kind, finding.change])).toEqual([
      ["unknown", null],
      [
        "missing_link",
        { kind: "add_link", aDeviceId: 4, aPort: "Gi0/23", bDeviceId: 2, bPort: "Gi0/20", linkKind: "chain" },
      ],
      // s_111 and the core both report CDP, and neither confirms their link.
      ["silent", null],
    ]);
  });
});
