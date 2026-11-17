import { describe, expect, it } from "vitest";

import { judgePort, parseMacTable } from "#/orpc/hub/mac-table";

/*===== MAC Tables =====*/

describe("parseMacTable", () => {
  it("reads the dynamic entries of a 2960 and leaves out headers, totals and the CPU", () => {
    const output = [
      "          Mac Address Table",
      "-------------------------------------------",
      "",
      "Vlan    Mac Address       Type        Ports",
      "----    -----------       --------    -----",
      " All    0100.0ccc.cccc    STATIC      CPU",
      "   2    0011.2233.4455    DYNAMIC     Gi0/7",
      " 185    0050.56A1.0001    DYNAMIC     GigabitEthernet0/7",
      "  10    a0b1.c2d3.e4f5    DYNAMIC     Po1",
      "Total Mac Addresses for this criterion: 3",
    ].join("\r\n");
    expect(parseMacTable(output)).toEqual([
      { vlan: 2, mac: "0011.2233.4455", port: "Gi0/7" },
      { vlan: 185, mac: "0050.56a1.0001", port: "Gi0/7" },
      { vlan: 10, mac: "a0b1.c2d3.e4f5", port: "Po1" },
    ]);
  });
});

const pc = (vlan: number, n: number) => ({ vlan, mac: `a0b1.c2d3.e4f${n}` });
const vm = (vlan: number, n: number) => ({ vlan, mac: `0050.56a1.000${n}` });

describe("judgePort", () => {
  it("takes several PCs in one VLAN for a hub", () => {
    expect(judgePort({ macs: [pc(2, 1), pc(2, 2), pc(2, 3)], accessVlan: 2, voiceVlan: undefined, isAp: false })).toBe(
      "hub",
    );
  });

  it("takes a phone with a PC behind it for a phone, with or without the voice VLAN known", () => {
    const macs = [pc(2, 1), pc(300, 2)];
    expect(judgePort({ macs, accessVlan: 2, voiceVlan: 300, isAp: false })).toBe("phone");
    expect(judgePort({ macs, accessVlan: 2, voiceVlan: undefined, isAp: false })).toBe("phone");
    expect(judgePort({ macs, accessVlan: undefined, voiceVlan: undefined, isAp: false })).toBe("phone");
  });

  it("still finds a hub behind a phone", () => {
    const macs = [pc(2, 1), pc(2, 2), pc(300, 3)];
    expect(judgePort({ macs, accessVlan: 2, voiceVlan: 300, isAp: false })).toBe("hub");
  });

  it("takes a PC beside its virtual machines for VMs, but not two PCs with one", () => {
    expect(judgePort({ macs: [pc(2, 1), vm(2, 1), vm(2, 2)], accessVlan: 2, voiceVlan: undefined, isAp: false })).toBe(
      "vms",
    );
    expect(judgePort({ macs: [pc(2, 1), pc(2, 2), vm(2, 1)], accessVlan: 2, voiceVlan: undefined, isAp: false })).toBe(
      "hub",
    );
  });

  it("takes an access point's port for an AP whatever its MACs", () => {
    expect(judgePort({ macs: [pc(2, 1), pc(2, 2), pc(2, 3)], accessVlan: 2, voiceVlan: undefined, isAp: true })).toBe(
      "ap",
    );
  });
});
