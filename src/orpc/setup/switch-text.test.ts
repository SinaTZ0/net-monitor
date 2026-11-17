import { describe, expect, it } from "vitest";

import { parseCdpDetail } from "#/orpc/setup/switch-text";

// As a 2960G on IOS 15.0 prints it: a switch with a domain, and a phone.
const CDP_DETAIL = `-------------------------
Device ID: core_4500_1.univ.local
Entry address(es):
  IP address: 192.168.0.2
Platform: cisco WS-C4507R+E,  Capabilities: Router Switch IGMP
Interface: GigabitEthernet0/24,  Port ID (outgoing port): TenGigabitEthernet1/15
Holdtime : 151 sec

Version :
Cisco IOS Software, IOS-XE Software, Catalyst 4500 L3 Switch Software (cat4500e-UNIVERSALK9-M), Version 03.06.06.E

advertisement version: 2
Native VLAN: 1
Duplex: full
Management address(es):
  IP address: 192.168.0.2

-------------------------
Device ID: SEP0023AB12CD34
Entry address(es):
  IP address: 192.168.5.31
Platform: Cisco IP Phone 7942,  Capabilities: Host Phone
Interface: GigabitEthernet0/10,  Port ID (outgoing port): Port 1
Holdtime : 168 sec
`;

describe("parseCdpDetail", () => {
  it("reads each neighbour with short port names, as the SNMP read stores them", () => {
    expect(parseCdpDetail(CDP_DETAIL.replaceAll("\n", "\r\n"))).toEqual([
      {
        localPort: "Gi0/24",
        remoteDeviceId: "core_4500_1.univ.local",
        remoteIp: "192.168.0.2",
        remotePort: "Te1/15",
        remotePlatform: "cisco WS-C4507R+E",
      },
      {
        localPort: "Gi0/10",
        remoteDeviceId: "SEP0023AB12CD34",
        remoteIp: "192.168.5.31",
        remotePort: "Port 1",
        remotePlatform: "Cisco IP Phone 7942",
      },
    ]);
  });
});
