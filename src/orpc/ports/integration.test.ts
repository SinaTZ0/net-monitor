import { describe, expect, it } from "vitest";

import { db } from "#/db/client.server";
import type { Database } from "#/db/client.server";
import { configVersion, device, link, networkInterface, trafficSample, wallJack } from "#/db/schema";
import { listErrorPorts, listUnusedPorts } from "#/orpc/ports/service";

/*===== Port Tools =====*/
// Against the real database, each case rolled back: the unused list sorts a switch's ports by the month rule (a
// never-up port waits on a switch added last week), leaves out its map link and trunk, and shows a shutdown apart;
// the error list ranks ports by the errors in the window, leaves out a port-channel, and weighs errors against traffic.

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

const now = new Date("2026-11-18T12:00:00Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

const CONFIG = [
  "interface GigabitEthernet0/4",
  " description Room 104",
  " switchport access vlan 50",
  " shutdown",
  "!",
  "interface GigabitEthernet0/22",
  " switchport mode trunk",
  "!",
  "interface GigabitEthernet0/9",
  " duplex half",
  "!",
].join("\n");

async function addSwitch({
  tx,
  name,
  ip,
  addedDaysAgo,
}: {
  tx: Database;
  name: string;
  ip: string;
  addedDaysAgo: number;
}) {
  const [{ id }] = await tx
    .insert(device)
    .values({ name, kind: "switch", mgmtIp: ip, source: "manual", createdAt: daysAgo(addedDaysAgo) })
    .returning({ id: device.id });
  await tx.insert(configVersion).values({ deviceId: id, sha256: "test", content: CONFIG, trigger: "manual" });
  const ports = await tx
    .insert(networkInterface)
    .values([
      { deviceId: id, ifIndex: 1, ifName: "Gi0/1", operStatus: "up", lastUpAt: now },
      { deviceId: id, ifIndex: 2, ifName: "Gi0/2", operStatus: "down", lastUpAt: daysAgo(40) },
      { deviceId: id, ifIndex: 3, ifName: "Gi0/3", operStatus: "down", lastUpAt: null },
      { deviceId: id, ifIndex: 4, ifName: "Gi0/4", operStatus: "down", lastUpAt: null },
      { deviceId: id, ifIndex: 9, ifName: "Gi0/9", operStatus: "up", lastUpAt: now },
      { deviceId: id, ifIndex: 22, ifName: "Gi0/22", operStatus: "down", lastUpAt: null },
      { deviceId: id, ifIndex: 24, ifName: "Gi0/24", operStatus: "down", lastUpAt: daysAgo(60) },
      { deviceId: id, ifIndex: 5001, ifName: "Po1", operStatus: "up", lastUpAt: now },
    ])
    .returning({ id: networkInterface.id, port: networkInterface.ifName });
  return { id, ports: new Map(ports.map((row) => [row.port, row.id])) };
}

describe("unused ports", () => {
  it("applies the month rule per switch, leaves out links and trunks, and lists shutdown ports apart", async () => {
    await inRollback(async (tx) => {
      const old = await addSwitch({ tx, name: "test-old", ip: "192.0.2.41", addedDaysAgo: 90 });
      const fresh = await addSwitch({ tx, name: "test-new", ip: "192.0.2.42", addedDaysAgo: 5 });
      await tx.insert(link).values({ aDeviceId: old.id, aPort: "Gi0/24", bLabel: "core", kind: "uplink" });
      await tx.insert(wallJack).values({ deviceId: old.id, port: "Gi0/3", label: "Room 103" });

      const { switches } = await listUnusedPorts({ db: tx, now });
      const oldRow = switches.find((entry) => entry.id === old.id)!;
      expect(oldRow.accessPorts).toBe(4);
      expect(oldRow.unused.map((entry) => entry.port)).toEqual(["Gi0/3", "Gi0/2"]);
      expect(oldRow.unused[0].jack).toBe("Room 103");
      expect(oldRow.waiting).toEqual([]);
      expect(oldRow.shutdown).toEqual([
        { port: "Gi0/4", lastUpAt: null, description: "Room 104", jack: null, accessVlan: 50 },
      ]);

      // Added five days ago: a never-up port isn't known yet; those last up 40 and 60 days ago (no link on this one)
      // are unused all the same, longest first.
      const freshRow = switches.find((entry) => entry.id === fresh.id)!;
      expect(freshRow.unused.map((entry) => entry.port)).toEqual(["Gi0/24", "Gi0/2"]);
      expect(freshRow.waiting.map((entry) => entry.port)).toEqual(["Gi0/3"]);
    });
  });
});

describe("error ports", () => {
  it("ranks ports by errors in the window, leaves out port-channels, and counts the traffic", async () => {
    await inRollback(async (tx) => {
      const sw = await addSwitch({ tx, name: "test-errors", ip: "192.0.2.43", addedDaysAgo: 90 });
      const sample = (port: string, minutes: number, inErr: number, outErr = 0) => ({
        interfaceId: sw.ports.get(port)!,
        ts: minutesAgo(minutes),
        inBps: 8_000_000,
        outBps: 0,
        inErr,
        outErr,
      });
      await tx.insert(trafficSample).values([
        sample("Gi0/1", 30, 0),
        sample("Gi0/1", 25, 5),
        sample("Gi0/1", 20, 3),
        sample("Gi0/9", 300, 0),
        sample("Gi0/9", 295, 20, 4),
        sample("Po1", 25, 900),
        // Two days ago: only in the 7-day window.
        sample("Gi0/2", 2 * 24 * 60, 500),
      ]);

      const day = await listErrorPorts({ db: tx, window: "24h", now });
      const mine = day.ports.filter((entry) => entry.deviceId === sw.id);
      expect(mine.map((entry) => [entry.port, entry.inErrors + entry.outErrors])).toEqual([
        ["Gi0/9", 24],
        ["Gi0/1", 8],
      ]);
      const [nine, one] = mine;
      expect(nine.duplex).toBe("half");
      expect(nine.causes[0]).toBe("duplex-set");
      expect(nine.lastHourErrors).toBe(0);
      expect(one.lastHourErrors).toBe(8);
      expect(one.pollsWithErrors).toBe(2);
      // 1 MB/s for the two 5-minute gaps between its three polls.
      expect(one.bytes).toBe(600_000_000);

      const week = await listErrorPorts({ db: tx, window: "7d", now });
      expect(week.ports.find((entry) => entry.deviceId === sw.id)?.port).toBe("Gi0/2");
    });
  });
});
