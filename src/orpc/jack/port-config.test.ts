import { describe, expect, it } from "vitest";

import { readPortConfig } from "#/orpc/jack/port-config";

/*===== Port Settings =====*/

const CONFIG = [
  "hostname s_311_2960g",
  "!",
  "interface GigabitEthernet0/1",
  " switchport access vlan 48",
  " switchport mode access",
  " switchport voice vlan 300",
  "!",
  "interface GigabitEthernet0/2",
  " switchport mode access",
  " no logging event link-status",
  "!",
  "interface GigabitEthernet0/24",
  " switchport mode trunk",
  "!",
  "interface Port-channel1",
  " switchport mode trunk",
  "!",
  "interface Vlan1",
  " ip address 192.168.0.27 255.255.255.0",
  "!",
  "end",
].join("\n");

describe("readPortConfig", () => {
  it("finds silent ports, trunks, access and voice VLANs of physical ports", () => {
    expect(readPortConfig(CONFIG)).toEqual({
      silentPorts: ["Gi0/2"],
      trunkPorts: ["Gi0/24"],
      vlans: { "Gi0/1": 48 },
      voiceVlans: { "Gi0/1": 300 },
      shutdownPorts: [],
      channelPorts: [],
      duplex: {},
      descriptions: {},
    });
  });

  it("treats every port as silent when link logging is off globally, unless the port turns it back on", () => {
    const config = CONFIG.replace(
      "!\ninterface GigabitEthernet0/1",
      "no logging event link-status global\n!\ninterface GigabitEthernet0/1",
    ).replace(
      " switchport mode trunk\n!\ninterface Port",
      " switchport mode trunk\n logging event link-status\n!\ninterface Port",
    );
    expect(readPortConfig(config).silentPorts).toEqual(["Gi0/1", "Gi0/2"]);
  });

  it("finds shut-down ports, port-channel members, a duplex set by hand and descriptions", () => {
    const config = [
      "interface GigabitEthernet0/3",
      " description Room 312",
      " duplex half",
      " shutdown",
      "!",
      "interface GigabitEthernet0/23",
      " channel-group 1 mode active",
      "!",
    ].join("\n");
    expect(readPortConfig(config)).toMatchObject({
      shutdownPorts: ["Gi0/3"],
      channelPorts: ["Gi0/23"],
      duplex: { "Gi0/3": "half" },
      descriptions: { "Gi0/3": "Room 312" },
    });
  });
});
