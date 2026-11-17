import { describe, expect, it } from "vitest";

import { db } from "#/db/client.server";
import type { Database } from "#/db/client.server";
import { device, event, link, networkInterface, wallJack } from "#/db/schema";
import { addFlapLine, startFlap } from "#/lib/mac-flap";
import { listLoops } from "#/orpc/loop/service";

/*===== Loops Page =====*/
// Against the real database, rolled back: a switch's flap events come back as one loop per port pair, each port with
// its wall jack, description and map link.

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

describe("loop list", () => {
  it("groups a switch's flaps per port pair with what is known of each port", async () => {
    await inRollback(async (tx) => {
      const [sw, core] = await tx
        .insert(device)
        .values([
          { name: "test-loop-switch", kind: "switch", mgmtIp: "192.0.2.41", source: "manual" },
          { name: "test-loop-core", kind: "core", mgmtIp: "192.0.2.42", source: "manual" },
        ])
        .returning({ id: device.id });
      await tx
        .insert(link)
        .values({ aDeviceId: sw.id, aPort: "Gi0/24", bDeviceId: core.id, bPort: "Gi1/0/1", kind: "uplink" });
      await tx
        .insert(networkInterface)
        .values({ deviceId: sw.id, ifIndex: 10007, ifName: "Gi0/7", ifAlias: "Room 312" });
      await tx.insert(wallJack).values({ deviceId: sw.id, port: "Gi0/7", label: "312 · B" });

      const now = new Date();
      const at = new Date(now.getTime() - 10 * 60_000);
      let data = startFlap({ mac: "0000.0000.0001", vlan: 10, ports: ["Gi0/7", "Gi0/24"], at });
      for (let n = 2; n <= 6; n++) data = addFlapLine({ data, mac: `0000.0000.000${n}`, vlan: 10, at: now });
      await tx.insert(event).values({ type: "mac_flap", at, deviceId: sw.id, data });

      const list = await listLoops({ db: tx, days: 1, now });
      const group = list.groups.find((entry) => entry.deviceId === sw.id);
      expect(group).toMatchObject({ loop: true, peakMacs: 6, count: 6, episodes: 1 });
      expect(group?.ports).toEqual([
        { name: "Gi0/7", description: "Room 312", jack: "312 · B", linkTo: null, trunk: false },
        { name: "Gi0/24", description: null, jack: null, linkTo: "test-loop-core", trunk: false },
      ]);
    });
  });
});
