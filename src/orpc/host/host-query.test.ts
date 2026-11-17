import { describe, expect, it } from "vitest";

import { parseHostQuery } from "#/orpc/host/host-query";

/*===== Host Queries =====*/

describe("parseHostQuery", () => {
  it("reads a whole MAC in the forms tools and stickers print it", () => {
    for (const text of [
      "aabb.ccdd.eeff",
      "AA:BB:CC:DD:EE:FF",
      "aa-bb-cc-dd-ee-ff",
      "AABBCCDDEEFF",
      " aabb ccdd eeff ",
    ]) {
      expect(parseHostQuery(text)).toEqual({ kind: "mac", mac: "aabb.ccdd.eeff" });
    }
  });

  it("reads a part of a MAC from 4 hex digits, and refuses fewer or anything not hex", () => {
    expect(parseHostQuery("EE:FF")).toEqual({ kind: "partial", digits: "eeff" });
    expect(parseHostQuery("dd-ee-ff")).toEqual({ kind: "partial", digits: "ddeeff" });
    expect(parseHostQuery("eef")).toEqual({ kind: "invalid" });
    expect(parseHostQuery("aabb.ccdd.eeff.00")).toEqual({ kind: "invalid" });
    expect(parseHostQuery("room 312")).toEqual({ kind: "invalid" });
    expect(parseHostQuery("")).toEqual({ kind: "invalid" });
  });

  it("reads an IPv4 address before hex digits, and refuses one out of range", () => {
    expect(parseHostQuery(" 10.20.8.15 ")).toEqual({ kind: "ip", ip: "10.20.8.15" });
    expect(parseHostQuery("192.168.000.024")).toEqual({ kind: "ip", ip: "192.168.0.24" });
    expect(parseHostQuery("10.20.8.256")).toEqual({ kind: "invalid" });
  });
});
