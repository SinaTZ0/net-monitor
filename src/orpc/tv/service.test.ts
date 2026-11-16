import { describe, expect, it } from "vitest";

import { isTvToken } from "#/orpc/tv/service";

/*===== TV Token =====*/
// The wall screen's link is the only thing between `/tv` and the map, so these are its access rules.

describe("isTvToken", () => {
  const expected = "k".repeat(32);

  it("accepts the configured key", () => {
    expect(isTvToken({ token: expected, expected })).toBe(true);
  });

  it("refuses another key, a prefix of it, and an empty one", () => {
    expect(isTvToken({ token: "x".repeat(32), expected })).toBe(false);
    expect(isTvToken({ token: expected.slice(0, 31), expected })).toBe(false);
    expect(isTvToken({ token: "", expected })).toBe(false);
  });

  it("refuses everything while TV_TOKEN is empty", () => {
    expect(isTvToken({ token: "", expected: "" })).toBe(false);
  });
});
