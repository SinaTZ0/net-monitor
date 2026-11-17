import { describe, expect, it } from "vitest";

import { parseArpTable } from "#/orpc/host/arp-table";

/*===== ARP Tables =====*/

describe("parseArpTable", () => {
  it("reads hosts and the core's own addresses, and leaves out the header and incomplete entries", () => {
    const output = [
      "Protocol  Address          Age (min)  Hardware Addr   Type   Interface",
      "Internet  192.168.0.1             -   0019.E7AA.0001  ARPA   Vlan1",
      "Internet  192.168.0.24           12   0011.2233.4455  ARPA   Vlan1",
      "Internet  10.20.8.15              0   f8bc.1200.0001  ARPA   Vlan2",
      "Internet  172.16.1.2            131   a0b1.c2d3.e4f5  ARPA   GigabitEthernet1/0/48",
      "Internet  10.20.8.99              0   Incomplete      ARPA   ",
      "",
    ].join("\r\n");
    expect(parseArpTable(output)).toEqual([
      { ip: "192.168.0.1", mac: "0019.e7aa.0001", interface: "Vlan1", vlan: 1, own: true },
      { ip: "192.168.0.24", mac: "0011.2233.4455", interface: "Vlan1", vlan: 1, own: false },
      { ip: "10.20.8.15", mac: "f8bc.1200.0001", interface: "Vlan2", vlan: 2, own: false },
      { ip: "172.16.1.2", mac: "a0b1.c2d3.e4f5", interface: "GigabitEthernet1/0/48", vlan: null, own: false },
    ]);
  });
});
