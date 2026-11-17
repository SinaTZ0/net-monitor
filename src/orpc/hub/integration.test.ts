import { readFileSync } from "node:fs";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { db } from "#/db/client.server";
import type { Database } from "#/db/client.server";
import { configVersion, device, macPort, macRead } from "#/db/schema";
import { normalizeConfig } from "#/orpc/config/config-text";
import { ConfigFetchError } from "#/orpc/config/ssh.server";
import { listHubs, readSwitchMacs } from "#/orpc/hub/service";

/*===== Hub Finder =====*/
// Against the real database, each case rolled back: a read lists only access ports with more than one MAC (never a
// trunk or the uplink's port-channel), keeps a port's busiest read after it quiets down, starts a port over when it
// comes back after the window, and records a switch it couldn't read.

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

const line = (vlan: number, mac: string, port: string) =>
  `${String(vlan).padStart(4)}    ${mac}    DYNAMIC     ${port}`;
const table = (lines: string[]) =>
  ["Vlan    Mac Address       Type        Ports", "----    -----------       --------    -----", ...lines].join("\r\n");

async function setUp(tx: Database) {
  const [{ id: deviceId }] = await tx
    .insert(device)
    .values({ name: "test-switch", kind: "switch", mgmtIp: "192.0.2.30", source: "manual", sshEnabled: true })
    .returning({ id: device.id });
  await tx.insert(configVersion).values({ deviceId, sha256: "test", content: config, trigger: "manual" });
  const output = { current: "" };
  const read = (at: Date) =>
    readSwitchMacs({
      db: tx,
      deviceId,
      now: at,
      account,
      exec: async () => ({ output: output.current, hostKey: "SHA256:test" }),
    });
  const rows = () => tx.select().from(macPort).where(eq(macPort.deviceId, deviceId));
  return { deviceId, output, read, rows };
}

describe("hub finder reads", () => {
  it("lists an access port with several MACs, never a trunk, and keeps its busiest read once it quiets", async () => {
    await inRollback(async (tx) => {
      const { deviceId, output, read, rows } = await setUp(tx);
      const first = new Date("2026-11-18T10:00:00Z");
      output.current = table([
        line(2, "f8bc.1200.0001", "Gi0/5"),
        line(2, "f8bc.1200.0002", "Gi0/5"),
        line(2, "f8bc.1200.0003", "Gi0/5"),
        line(2, "f8bc.1200.0004", "Gi0/7"),
        line(10, "f8bc.1200.0005", "Gi0/22"),
        line(10, "f8bc.1200.0006", "Gi0/22"),
        line(10, "f8bc.1200.0007", "Po1"),
        line(10, "f8bc.1200.0008", "Po1"),
      ]);
      expect(await read(first)).toEqual({ kind: "read", ports: 1 });
      expect((await rows()).map((row) => row.port)).toEqual(["Gi0/5"]);

      const later = new Date("2026-11-18T10:30:00Z");
      output.current = table([line(2, "f8bc.1200.0001", "Gi0/5")]);
      await read(later);
      const [row] = await rows();
      expect(row.macs).toHaveLength(1);
      expect(row.peakMacs).toHaveLength(3);
      expect(row.lastSeenAt).toEqual(first);
      expect(row.readAt).toEqual(later);

      const list = await listHubs({ db: tx, now: later });
      const listed = list.ports.find((entry) => entry.deviceId === deviceId);
      expect(listed).toMatchObject({ port: "Gi0/5", kind: "hub", accessVlan: 2 });
    });
  });

  it("starts a port over when it comes back after the window", async () => {
    await inRollback(async (tx) => {
      const { output, read, rows } = await setUp(tx);
      output.current = table([0, 1, 2].map((index) => line(2, `f8bc.1200.000${index}`, "Gi0/5")));
      await read(new Date("2026-11-01T10:00:00Z"));
      const back = new Date("2026-11-18T10:00:00Z");
      output.current = table([0, 1].map((index) => line(2, `f8bc.1200.000${index}`, "Gi0/5")));
      await read(back);
      const [row] = await rows();
      expect(row.firstSeenAt).toEqual(back);
      expect(row.peakMacs).toHaveLength(2);
    });
  });

  it("records a switch it couldn't read", async () => {
    await inRollback(async (tx) => {
      const { deviceId } = await setUp(tx);
      const outcome = await readSwitchMacs({
        db: tx,
        deviceId,
        account,
        exec: () => Promise.reject(new ConfigFetchError("the switch refused the user or password")),
      });
      expect(outcome).toEqual({ kind: "failed", reason: "the switch refused the user or password" });
      const [status] = await tx.select().from(macRead).where(eq(macRead.deviceId, deviceId));
      expect(status).toMatchObject({ error: "the switch refused the user or password", readAt: null });
    });
  });
});
