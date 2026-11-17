import { describe, expect, it } from "vitest";

import { linkState } from "#/orpc/map/link-state";

const wentDownAt = new Date("2026-11-17T07:12:00Z");

describe("linkState", () => {
  it("calls a link down when one end's port was up before and isn't now, though the other still says up", () => {
    expect(
      linkState([
        { operStatus: "up", lastUpAt: new Date(), fresh: true },
        { operStatus: "down", lastUpAt: wentDownAt, fresh: true },
      ]),
    ).toEqual({ state: "down", downSince: wentDownAt });
  });

  it("leaves a port that has never been up as not connected, not down", () => {
    expect(linkState([{ operStatus: "down", lastUpAt: null, fresh: true }]).state).toBe("not-connected");
  });

  it("ignores a status read before its switch stopped answering SNMP", () => {
    expect(linkState([{ operStatus: "down", lastUpAt: wentDownAt, fresh: false }]).state).toBe("unknown");
  });
});
