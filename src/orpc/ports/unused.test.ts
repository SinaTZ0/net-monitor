import { describe, expect, it } from "vitest";

import { readPortConfig } from "#/orpc/jack/port-config";
import { judgePort } from "#/orpc/ports/unused";

/*===== Unused Ports =====*/
// The month rule: last up 30+ days ago is unused; never up only counts once the switch was watched that long; trunks,
// port-channel members, map links and empty slots are never access ports; a port shut down by hand is apart.

const now = new Date("2026-11-18T12:00:00Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
const config = readPortConfig(
  [
    "interface GigabitEthernet0/20",
    " shutdown",
    "!",
    "interface GigabitEthernet0/22",
    " switchport mode trunk",
    "!",
    "interface GigabitEthernet0/23",
    " channel-group 1 mode active",
    "!",
  ].join("\n"),
);

const judge = (entry: { port: string; operStatus?: string; lastUpAt?: Date | null }, watchedDays = 90) =>
  judgePort({
    entry: { operStatus: "down", lastUpAt: null, ...entry },
    config,
    skipped: new Set(["Gi0/24"]),
    watchedSince: daysAgo(watchedDays),
    now,
  });

describe("judgePort", () => {
  it("calls a port unused once it was last up a month ago, and in use if up since", () => {
    expect(judge({ port: "Gi0/1", lastUpAt: daysAgo(31) })).toBe("unused");
    expect(judge({ port: "Gi0/1", lastUpAt: daysAgo(29) })).toBe("in-use");
    expect(judge({ port: "Gi0/1", operStatus: "up", lastUpAt: daysAgo(40) })).toBe("in-use");
  });

  it("counts a port never seen up only on a switch watched for a month", () => {
    expect(judge({ port: "Gi0/2" }, 45)).toBe("unused");
    expect(judge({ port: "Gi0/2" }, 3)).toBe("too-soon");
  });

  it("leaves out trunks, channel members, map links, empty slots and non-physical ports; shutdown is apart", () => {
    expect(judge({ port: "Gi0/22" })).toBe("skipped");
    expect(judge({ port: "Gi0/23" })).toBe("skipped");
    expect(judge({ port: "Gi0/24" })).toBe("skipped");
    expect(judge({ port: "Gi0/25", operStatus: "notPresent" })).toBe("skipped");
    expect(judge({ port: "Po1" })).toBe("skipped");
    expect(judge({ port: "Vl1" })).toBe("skipped");
    expect(judge({ port: "Gi0/20" })).toBe("shutdown");
  });
});
