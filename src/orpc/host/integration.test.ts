import { readFileSync } from "node:fs";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { db } from "#/db/client.server";
import type { Database } from "#/db/client.server";
import { arpChange, configVersion, device } from "#/db/schema";
import { normalizeConfig } from "#/orpc/config/config-text";
import { findHost, readCoreArp } from "#/orpc/host/service";
import { readSwitchMacs } from "#/orpc/hub/service";

/*===== Find a Host =====*/
// Against the real database, each case rolled back: a MAC is found on the access port the switch learned it on, never
// on an uplink, with the port it was on before when it moved; an IP is found through the core's ARP table, and an IP
// whose MAC changes between reads is recorded.

async function inRollback(fn: (tx: Database) => Promise<void>): Promise<void> {
  const rollback = new Error("rollback");
  await db
    .transaction(async (tx) => {
      await fn(tx);
      throw rollback;
    })
    .catch((error: unknown) => {
      if (error !== rollback) throw error;
    });
}

/** s_013's config: Gi0/1–21 access ports, Gi0/22–24 trunks (Gi0/23–24 in Po1). */
const config = normalizeConfig(readFileSync("field-data/configs/s_013_2960g-confg.redacted.txt", "utf8"));
const account = { username: "nmon", password: "test" };

const macLine = (vlan: number, mac: string, port: string) =>
  `${String(vlan).padStart(4)}    ${mac}    DYNAMIC     ${port}`;
const macTable = (lines: string[]) =>
  ["Vlan    Mac Address       Type        Ports", "----    -----------       --------    -----", ...lines].join("\r\n");
const arpLine = (ip: string, mac: string, age = "3") =>
  `Internet  ${ip.padEnd(15)} ${age.padStart(5)}   ${mac}  ARPA   Vlan2`;

async function setUp(tx: Database) {
  const [{ id: switchId }, { id: coreId }] = await tx
    .insert(device)
    .values([
      { name: "test-switch", kind: "switch", mgmtIp: "192.0.2.30", source: "manual", sshEnabled: true },
      { name: "test-core", kind: "core", mgmtIp: "192.0.2.31", source: "manual", sshEnabled: true },
    ])
    .returning({ id: device.id });
  await tx.insert(configVersion).values({ deviceId: switchId, sha256: "test", content: config, trigger: "manual" });
  const output = { current: "" };
  const exec = async () => ({ output: output.current, hostKey: "SHA256:test" });
  const readMacs = (at: Date) => readSwitchMacs({ db: tx, deviceId: switchId, now: at, account, exec });
  const readArp = (at: Date) => readCoreArp({ db: tx, deviceId: coreId, now: at, account, exec });
  return { switchId, coreId, output, readMacs, readArp };
}

const at = (minute: number) => new Date(Date.UTC(2026, 10, 18, 10, minute));
const arpTable = (mac: string) =>
  [
    "Protocol  Address          Age (min)  Hardware Addr   Type   Interface",
    arpLine("10.20.8.1", "0019.e7aa.0001", "-"),
    arpLine("10.20.8.15", mac),
  ].join("\r\n");

const HOST = "f8bc.1200.00aa";
const ELSEWHERE = "3024.a900.00bb";

describe("find a host", () => {
  it("finds a MAC on its access port, never on an uplink, and keeps the port it moved from", async () => {
    await inRollback(async (tx) => {
      const { switchId, output, readMacs } = await setUp(tx);
      const first = new Date("2026-11-18T09:00:00Z");
      output.current = macTable([
        macLine(2, HOST, "Gi0/5"),
        macLine(2, HOST, "Po1"),
        macLine(10, ELSEWHERE, "Po1"),
        macLine(10, ELSEWHERE, "Gi0/22"),
      ]);
      await readMacs(first);
      const later = new Date("2026-11-18T09:30:00Z");
      output.current = macTable([macLine(2, HOST, "Gi0/9"), macLine(10, ELSEWHERE, "Po1")]);
      await readMacs(later);

      const found = await findHost({ db: tx, q: "F8-BC-12-00-00-AA", now: later });
      expect(found.query).toEqual({ kind: "mac", mac: HOST });
      expect(found.matches).toHaveLength(1);
      expect(found.matches[0].places.map((place) => [place.deviceId, place.port, place.lastSeenAt])).toEqual([
        [switchId, "Gi0/9", later],
        [switchId, "Gi0/5", first],
      ]);

      // Seen only on the uplink and a trunk: on no access port of this switch.
      expect((await findHost({ db: tx, q: ELSEWHERE, now: later })).matches).toEqual([]);
      // A part of the MAC, as a sticker prints it.
      const partial = await findHost({ db: tx, q: "00:aa", now: later });
      expect(partial.matches.map((match) => match.mac)).toContain(HOST);
    });
  });

  it("finds an IP through the core's ARP table and records its MAC changing", async () => {
    await inRollback(async (tx) => {
      const { coreId, output, readMacs, readArp } = await setUp(tx);
      output.current = macTable([macLine(2, HOST, "Gi0/5")]);
      await readMacs(at(0));

      output.current = arpTable(HOST);
      expect(await readArp(at(0))).toEqual({ kind: "read", entries: 2, changes: 0 });
      output.current = arpTable(ELSEWHERE);
      expect(await readArp(at(5))).toEqual({ kind: "read", entries: 2, changes: 1 });
      output.current = arpTable(HOST);
      expect(await readArp(at(10))).toEqual({ kind: "read", entries: 2, changes: 1 });

      const changes = await tx.select().from(arpChange).where(eq(arpChange.deviceId, coreId)).orderBy(arpChange.at);
      expect(changes.map((row) => [row.ip, row.fromMac, row.toMac, row.fromSeenAt, row.at])).toEqual([
        ["10.20.8.15", HOST, ELSEWHERE, at(0), at(5)],
        ["10.20.8.15", ELSEWHERE, HOST, at(5), at(10)],
      ]);

      const found = await findHost({ db: tx, q: "10.20.8.15", now: at(10) });
      expect(found.matches.map((match) => [match.mac, match.ipLastSeenAt, match.places[0]?.port ?? null])).toEqual([
        [HOST, at(10), "Gi0/5"],
        [ELSEWHERE, at(5), null],
      ]);
      expect((await findHost({ db: tx, q: "10.20.8.1", now: at(10) })).matches[0].own).toBe(true);
    });
  });
});
