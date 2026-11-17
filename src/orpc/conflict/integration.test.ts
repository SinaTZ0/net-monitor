import { readFileSync } from "node:fs";

import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { db } from "#/db/client.server";
import type { Database } from "#/db/client.server";
import { configVersion, device, event, user } from "#/db/schema";
import { normalizeConfig } from "#/orpc/config/config-text";
import { listConflicts, noteConflict } from "#/orpc/conflict/service";
import { readCoreArp } from "#/orpc/host/service";
import { readSwitchMacs } from "#/orpc/hub/service";

/*===== IP Conflicts =====*/
// Against the real database, rolled back: a core's ARP reads that flip an IP between two MACs make a conflict, each
// machine located through the switches' MAC-table reads; the read raises one alert per IP, and a known IP none. A
// switch's own address taken (an `ip_duplicate` event) comes with where the other machine is plugged in.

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

/** s_013's config: Gi0/1–21 access ports, Gi0/22–24 trunks. */
const config = normalizeConfig(readFileSync("field-data/configs/s_013_2960g-confg.redacted.txt", "utf8"));
const account = { username: "nmon", password: "test" };

const PC = "f8bc.1200.00aa";
const INTRUDER = "b8ca.3a00.00bb";
const NOTED = "3024.a900.00cc";
const IP = "192.0.2.115";
const KNOWN_IP = "192.0.2.116";

const at = (minute: number) => new Date(Date.UTC(2026, 10, 18, 10, minute));
const macTable = [
  "Vlan    Mac Address       Type        Ports",
  "----    -----------       --------    -----",
  `   2    ${PC}    DYNAMIC     Gi0/5`,
].join("\r\n");
const arpTable = (mac: string) =>
  [
    "Protocol  Address          Age (min)  Hardware Addr   Type   Interface",
    `Internet  ${IP.padEnd(15)}     3   ${mac}  ARPA   Vlan2`,
    `Internet  ${KNOWN_IP.padEnd(15)}     3   ${mac === PC ? NOTED : PC}  ARPA   Vlan2`,
  ].join("\r\n");

describe("ip conflicts", () => {
  it("locates both machines of an IP flipping between them, alerts once, and not for a known IP", async () => {
    await inRollback(async (tx) => {
      const [{ id: switchId }, { id: coreId }] = await tx
        .insert(device)
        .values([
          { name: "test-switch", kind: "switch", mgmtIp: "192.0.2.30", source: "manual", sshEnabled: true },
          { name: "test-core", kind: "core", mgmtIp: "192.0.2.31", source: "manual", sshEnabled: true },
        ])
        .returning({ id: device.id });
      await tx.insert(configVersion).values({ deviceId: switchId, sha256: "test", content: config, trigger: "manual" });
      const output = { current: macTable };
      const exec = async () => ({ output: output.current, hostKey: "SHA256:test" });
      await readSwitchMacs({ db: tx, deviceId: switchId, now: at(0), account, exec });
      await tx.insert(user).values({ id: "test-admin", name: "Test", email: "test-admin@example.test", role: "admin" });
      await noteConflict({ db: tx, ip: KNOWN_IP, note: "lab", userId: "test-admin" });

      /*------ A → B → A → B: one alert ------*/
      for (const [minute, mac] of [
        [0, PC],
        [5, INTRUDER],
        [10, PC],
        [15, INTRUDER],
      ] as const) {
        output.current = arpTable(mac);
        await readCoreArp({ db: tx, deviceId: coreId, now: at(minute), account, exec });
      }
      const alerts = await tx
        .select({ data: event.data })
        .from(event)
        .where(and(eq(event.type, "ip_conflict"), eq(event.deviceId, coreId)));
      expect(alerts.map((row) => row.data.ip)).toEqual([IP]);

      /*------ The Page ------*/
      await tx.insert(event).values({
        type: "ip_duplicate",
        at: at(12),
        deviceId: switchId,
        data: { ip: "192.0.2.30", interface: "Vlan1", mac: PC, count: 3, lastAt: at(14).toISOString() },
      });
      const list = await listConflicts({ db: tx, days: 1, now: at(20) });
      const conflict = list.conflicts.find((entry) => entry.ip === IP);
      expect(conflict).toMatchObject({ coreId, interface: "Vlan2", vlan: 2, active: true, changes: 3, note: null });
      expect(conflict?.machines.map((machine) => [machine.mac, machine.takes, machine.place?.port ?? null])).toEqual([
        [INTRUDER, 2, null],
        [PC, 1, "Gi0/5"],
      ]);
      expect(list.conflicts.find((entry) => entry.ip === KNOWN_IP)?.note?.text).toBe("lab");
      const taken = list.taken.find((entry) => entry.deviceId === switchId);
      expect(taken).toMatchObject({ ip: "192.0.2.30", mac: PC, count: 3, active: true });
      expect(taken?.macPlace?.port).toBe("Gi0/5");
    });
  });
});
