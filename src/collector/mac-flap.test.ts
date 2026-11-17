import { describe, expect, it } from "vitest";

import { createFolds, FOLD_GAP_MS, FOLD_MAX_MS } from "#/collector/syslog-folds";
import { parseSyslogLine, syslogFact } from "#/collector/syslog-parse";
import { addFlapLine, FLAP_MAX_MACS, isLoopEpisode, startFlap } from "#/lib/mac-flap";

/*===== MAC Flap and Duplicate Address Lines =====*/
// Shaped on lines from 2960 / 3750 / IOS-XE switches and the Catalyst 4500 as they are posted in Cisco's community and
// docs: the same sentence, with short or stack port names, a port-channel, an uptime timestamp, a colon MAC.

const factOf = (line: string) => syslogFact(parseSyslogLine(line));

describe("MAC flap lines", () => {
  it("reads the MAC, VLAN and both ports, in a fixed order, from the IOS variants", () => {
    expect(
      factOf(
        "<188>1234: 001234: Nov 18 10:12:03.120 Tehran: %SW_MATM-4-MACFLAP_NOTIF: Host 0050.56A1.0001 in vlan 2 is flapping between port Gi0/7 and port Gi0/5",
      ),
    ).toEqual({ type: "mac_flap", mac: "0050.56a1.0001", vlan: 2, ports: ["Gi0/5", "Gi0/7"] });
    // 2960 with `service timestamps log uptime`, as on most of the campus switches today (PLAN.md 4.0).
    expect(
      factOf(
        "40371: 5w2d: %SW_MATM-4-MACFLAP_NOTIF: Host e41f.13fc.7781 in vlan 1 is flapping between port Gi0/17 and port Gi0/15",
      ),
    ).toEqual({ type: "mac_flap", mac: "e41f.13fc.7781", vlan: 1, ports: ["Gi0/15", "Gi0/17"] });
    // A 3750 stack, one end a port-channel.
    expect(
      factOf(
        "<188>88: 000088: *Mar  1 00:10:12.004: %SW_MATM-4-MACFLAP_NOTIF: Host 0025.9035.0c3c in vlan 160 is flapping between port Gi1/0/5 and port Po1",
      ),
    ).toEqual({ type: "mac_flap", mac: "0025.9035.0c3c", vlan: 160, ports: ["Gi1/0/5", "Po1"] });
    // Catalyst 4500: another tag, a colon MAC, long port names.
    expect(
      factOf(
        "%C4K_EBM-4-HOSTFLAPPING: Host 00:1A:A0:E6:A3:2F in vlan 10 is flapping between port GigabitEthernet2/1 and port GigabitEthernet1/1",
      ),
    ).toEqual({ type: "mac_flap", mac: "001a.a0e6.a32f", vlan: 10, ports: ["Gi1/1", "Gi2/1"] });
  });

  it("gives no fact for a flap line it can't read", () => {
    expect(factOf("%SW_MATM-4-MACFLAP_NOTIF: Host zz in vlan 2 is flapping between port Gi0/5 and port Gi0/7")).toBe(
      null,
    );
  });
});

describe("duplicate address lines", () => {
  it("reads the switch's address, its interface and the other machine's MAC", () => {
    expect(
      factOf(
        "<188>12: 000012: Nov 18 10:12:03.120 Tehran: %IP-4-DUPADDR: Duplicate address 192.168.0.24 on Vlan1, sourced by 0011.2233.4455",
      ),
    ).toEqual({ type: "ip_duplicate", ip: "192.168.0.24", interface: "Vlan1", mac: "0011.2233.4455" });
    expect(factOf("%IP-4-DUPADDR: Duplicate address 10.1.1.1 on FastEthernet0/0, sourced by 0000.0C07.AC01")).toEqual({
      type: "ip_duplicate",
      ip: "10.1.1.1",
      interface: "FastEthernet0/0",
      mac: "0000.0c07.ac01",
    });
  });
});

/*===== Folding and Judging =====*/

describe("flap episodes", () => {
  const at = new Date("2026-11-18T10:00:00Z");
  const later = (ms: number) => new Date(at.getTime() + ms);

  it("folds lines while they keep coming, and starts over after a pause or an hour", () => {
    const folds = createFolds<string>();
    expect(folds.find("s1 Gi0/5 Gi0/7", at)).toBe(null);
    folds.keep("s1 Gi0/5 Gi0/7", { eventId: 1, data: "first", at });
    expect(folds.find("s1 Gi0/5 Gi0/7", later(10_000))?.eventId).toBe(1);
    expect(folds.find("s1 Gi0/5 Gi0/9", later(10_000))).toBe(null);
    // A line every few minutes keeps the episode open, up to an hour.
    for (let ms = 0; ms <= FOLD_MAX_MS; ms += FOLD_GAP_MS - 1000) {
      folds.keep("s1 Gi0/5 Gi0/7", { eventId: 1, data: "more", at: later(ms) });
    }
    expect(folds.find("s1 Gi0/5 Gi0/7", later(FOLD_MAX_MS + 1000))).toBe(null);
    folds.keep("s2 Gi0/1 Gi0/2", { eventId: 2, data: "x", at });
    expect(folds.find("s2 Gi0/1 Gi0/2", later(FOLD_GAP_MS + 1))).toBe(null);
  });

  it("calls an episode a loop only when enough different MACs flap in it", () => {
    let data = startFlap({ mac: "0000.0000.0001", vlan: 1, ports: ["Gi0/5", "Gi0/7"], at });
    for (let n = 0; n < 20; n++) data = addFlapLine({ data, mac: "0000.0000.0001", vlan: 1, at });
    expect(data.count).toBe(21);
    expect(isLoopEpisode(data)).toBe(false);
    for (let n = 2; n <= 5; n++) data = addFlapLine({ data, mac: `0000.0000.000${n}`, vlan: 1, at });
    expect(data.macs).toHaveLength(5);
    expect(isLoopEpisode(data)).toBe(true);
  });

  it("stops listing MACs past the cap but keeps counting", () => {
    let data = startFlap({ mac: "0000.0000.0000", vlan: 1, ports: ["Gi0/5", "Gi0/7"], at });
    for (let n = 1; n <= FLAP_MAX_MACS + 10; n++) {
      data = addFlapLine({ data, mac: `0000.0000.${String(n).padStart(4, "0")}`, vlan: 1, at });
    }
    expect(data.macs).toHaveLength(FLAP_MAX_MACS);
    expect(data.truncated).toBe(true);
    expect(data.count).toBe(FLAP_MAX_MACS + 11);
  });
});
