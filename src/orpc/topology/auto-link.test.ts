import { describe, expect, it } from "vitest";

import { findAutoLinks } from "#/orpc/topology/auto-link";
import type { AutoLinkDevice } from "#/orpc/topology/auto-link";
import type { DriftNeighbor } from "#/orpc/topology/drift";

const device = (id: number, name: string, extra: Partial<AutoLinkDevice> = {}): AutoLinkDevice => ({
  id,
  name,
  mgmtIp: `192.168.0.${id}`,
  kind: "switch",
  snmpEnabled: true,
  parentDeviceId: null,
  buildingId: 1,
  ...extra,
});

// The core is in the other building; s_212 already hangs off it, s_213 and s_999 are new.
const devices = [
  device(1, "core", { kind: "core", buildingId: 2 }),
  device(2, "s_212", { parentDeviceId: 1 }),
  device(3, "s_213"),
  device(4, "s_999", { buildingId: 3 }),
];
const links = [{ id: 10, aDeviceId: 2, aPort: "Gi0/24", bDeviceId: 1, bPort: "Gi1/0/15", members: null }];

const cdp = (deviceId: number, localPort: string, remote: string, remotePort: string): DriftNeighbor => ({
  deviceId,
  localPort,
  remoteDeviceId: remote,
  remoteIp: null,
  remotePort,
  remotePlatform: null,
});

describe("findAutoLinks", () => {
  it("adds a link both ends report, away from the core, and gives the new switch its upstream device", () => {
    const added = findAutoLinks({
      devices,
      links,
      ignoredKeys: new Set(),
      neighbors: [cdp(2, "Gi0/22", "s_213", "GigabitEthernet0/24"), cdp(3, "Gi0/24", "s_212", "GigabitEthernet0/22")],
    });
    expect(added).toEqual([
      { aDeviceId: 3, aPort: "Gi0/24", bDeviceId: 2, bPort: "Gi0/22", linkKind: "chain", setParent: true },
    ]);
  });

  it("links a switch to a core in another building, but not to another building's switch", () => {
    const added = findAutoLinks({
      devices,
      links,
      ignoredKeys: new Set(),
      neighbors: [
        cdp(3, "Gi0/23", "core.univ.local", "GigabitEthernet1/0/9"),
        cdp(1, "Gi1/0/9", "s_213", "GigabitEthernet0/23"),
        cdp(3, "Gi0/1", "s_999", "GigabitEthernet0/1"),
        cdp(4, "Gi0/1", "s_213", "GigabitEthernet0/1"),
      ],
    });
    expect(added).toEqual([
      { aDeviceId: 3, aPort: "Gi0/23", bDeviceId: 1, bPort: "Gi1/0/9", linkKind: "uplink", setParent: true },
    ]);
  });

  it("leaves one-sided entries, port-channels, taken ports and ignored pairs to an admin", () => {
    const added = findAutoLinks({
      devices: [...devices, device(5, "s_214"), device(6, "s_215")],
      links,
      ignoredKeys: new Set(["missing:5:6"]),
      neighbors: [
        // One-sided: s_213 doesn't report s_212.
        cdp(2, "Gi0/21", "s_213", "GigabitEthernet0/24"),
        // Two ports between s_212 and s_214: a port-channel.
        cdp(2, "Gi0/1", "s_214", "GigabitEthernet0/1"),
        cdp(2, "Gi0/2", "s_214", "GigabitEthernet0/2"),
        cdp(5, "Gi0/1", "s_212", "GigabitEthernet0/1"),
        cdp(5, "Gi0/2", "s_212", "GigabitEthernet0/2"),
        // s_212's Gi0/24 is already its uplink.
        cdp(2, "Gi0/24", "s_215", "GigabitEthernet0/24"),
        cdp(6, "Gi0/24", "s_212", "GigabitEthernet0/24"),
        // An admin ignored s_214 – s_215.
        cdp(5, "Gi0/5", "s_215", "GigabitEthernet0/5"),
        cdp(6, "Gi0/5", "s_214", "GigabitEthernet0/5"),
      ],
    });
    expect(added).toEqual([]);
  });
});
