import { describe, expect, it } from "vitest";

import { likelyCauses, rankErrorPorts } from "#/orpc/ports/error-causes";

/*===== Error Ports =====*/

const at = (minute: number) => new Date(Date.UTC(2026, 10, 18, 10, minute));

describe("rankErrorPorts", () => {
  it("puts the most errors first, then the one that erred last", () => {
    const ranked = rankErrorPorts([
      { deviceName: "s_411", port: "Gi0/3", inErrors: 10, outErrors: 0, lastAt: at(5) },
      { deviceName: "s_412", port: "Gi0/9", inErrors: 40, outErrors: 2, lastAt: at(1) },
      { deviceName: "s_413", port: "Gi0/2", inErrors: 6, outErrors: 4, lastAt: at(9) },
    ]);
    expect(ranked.map((entry) => entry.deviceName)).toEqual(["s_412", "s_413", "s_411"]);
  });
});

describe("likelyCauses", () => {
  it("blames the cable and the far end's card for input errors on an access port", () => {
    expect(likelyCauses({ inErrors: 9, outErrors: 0, duplex: null, link: null })).toEqual(["cable", "nic"]);
  });

  it("suspects a duplex mismatch when the port also errs on the way out, or has a duplex set by hand", () => {
    expect(likelyCauses({ inErrors: 9, outErrors: 3, duplex: null, link: null })).toEqual(["duplex", "cable", "nic"]);
    expect(likelyCauses({ inErrors: 9, outErrors: 0, duplex: "half", link: null })[0]).toBe("duplex-set");
  });

  it("names the cable or module between two switches on an uplink", () => {
    expect(likelyCauses({ inErrors: 9, outErrors: 0, duplex: null, link: "uplink" })).toEqual(["link-cable"]);
  });
});
