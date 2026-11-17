import { describe, expect, it } from "vitest";

import { addressesBetween } from "#/orpc/device/address-range";

describe("addressesBetween", () => {
  it("walks across an octet boundary, both ends included", () => {
    expect(addressesBetween({ from: "10.0.0.254", to: "10.0.1.1" })).toEqual([
      "10.0.0.254",
      "10.0.0.255",
      "10.0.1.0",
      "10.0.1.1",
    ]);
  });

  it("is empty when the end comes before the start", () => {
    expect(addressesBetween({ from: "10.0.0.9", to: "10.0.0.1" })).toEqual([]);
  });
});
