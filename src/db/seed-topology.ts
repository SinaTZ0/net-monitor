import { readFile } from "node:fs/promises";

import { eq, notInArray, sql } from "drizzle-orm";
import { z } from "zod";

import { db } from "#/db/client.server";
import { area, building, device, link } from "#/db/schema";
import { topologyFileSchema } from "#/db/topology-file";

/*===== Topology Seed =====*/
// Loads a topology file (`src/db/topology-file.ts`) into the database: `pnpm db:seed:topology [file]`, the reviewed
// `topology/topology.json` by default, or `pnpm db:seed:sim` for the simulated network. Idempotent, in one
// transaction: rows are matched by name (buildings, areas, devices; a device also by its address) and by a link's
// downstream end, and updated in place, so ids, status and history survive a re-run.
//
// - Positions are only filled in where the database has none: what an admin arranged on the map wins over the file.
// - Nothing is deleted. Devices in the database but not in the file are listed, to remove by hand.

const path = process.argv[2] ?? "topology/topology.json";
const parsed = topologyFileSchema.safeParse(JSON.parse(await readFile(path, "utf8")));
if (!parsed.success) throw new Error(`${path} is not a valid topology file:\n${z.prettifyError(parsed.error)}`);
const file = parsed.data;

const counts = await db.transaction(async (tx) => {
  /*------ Buildings and Areas ------*/
  const buildingIds = new Map<string, number>();
  const areaIds = new Map<string, number>();
  for (const entry of file.buildings) {
    const [row] = await tx
      .insert(building)
      .values({ name: entry.name, sort: entry.sort, mapX: entry.map?.x, mapY: entry.map?.y })
      .onConflictDoUpdate({
        target: building.name,
        set: {
          sort: entry.sort,
          mapX: sql`coalesce(${building.mapX}, excluded.map_x)`,
          mapY: sql`coalesce(${building.mapY}, excluded.map_y)`,
        },
      })
      .returning({ id: building.id });
    buildingIds.set(entry.name, row.id);

    for (const floor of entry.areas) {
      const [areaRow] = await tx
        .insert(area)
        .values({
          buildingId: row.id,
          name: floor.name,
          kind: floor.kind,
          sort: floor.sort,
          positionX: floor.box?.x,
          positionY: floor.box?.y,
          width: floor.box?.width,
          height: floor.box?.height,
        })
        .onConflictDoUpdate({
          target: [area.buildingId, area.name],
          set: {
            kind: floor.kind,
            sort: floor.sort,
            // The box moves as one: either the map's or the file's, never half of each.
            positionX: sql`case when ${area.positionX} is null then excluded.position_x else ${area.positionX} end`,
            positionY: sql`case when ${area.positionX} is null then excluded.position_y else ${area.positionY} end`,
            width: sql`case when ${area.positionX} is null then excluded.width else ${area.width} end`,
            height: sql`case when ${area.positionX} is null then excluded.height else ${area.height} end`,
          },
        })
        .returning({ id: area.id });
      areaIds.set(`${entry.name}\n${floor.name}`, areaRow.id);
    }
  }

  /*------ Devices ------*/
  // Two passes: every device must exist before a parent can point at it.
  const deviceIds = new Map<string, number>();
  for (const entry of file.devices) {
    const values = {
      name: entry.name,
      kind: entry.kind,
      icon: entry.icon,
      mgmtIp: entry.mgmtIp,
      buildingId: buildingIds.get(entry.building)!,
      areaId: entry.area === null ? null : areaIds.get(`${entry.building}\n${entry.area}`)!,
      side: entry.side,
      model: entry.model,
      osVersion: entry.osVersion,
      snmpEnabled: entry.snmpEnabled,
      sshEnabled: entry.sshEnabled,
      source: entry.source,
      notes: entry.notes,
    };
    // By name first, so a device whose address changed in the file is moved, not added twice; then by address.
    const [existing] = await tx
      .select({ id: device.id, positionX: device.positionX })
      .from(device)
      .where(eq(device.name, entry.name))
      .limit(1);
    const position = { positionX: entry.position?.x ?? null, positionY: entry.position?.y ?? null };
    if (existing) {
      await tx
        .update(device)
        .set({ ...values, ...(existing.positionX === null ? position : {}) })
        .where(eq(device.id, existing.id));
      deviceIds.set(entry.name, existing.id);
    } else {
      const [row] = await tx
        .insert(device)
        .values({ ...values, ...position })
        .onConflictDoUpdate({ target: device.mgmtIp, set: values })
        .returning({ id: device.id });
      deviceIds.set(entry.name, row.id);
    }
  }
  for (const entry of file.devices) {
    await tx
      .update(device)
      .set({ parentDeviceId: entry.parent === null ? null : deviceIds.get(entry.parent)! })
      .where(eq(device.id, deviceIds.get(entry.name)!));
  }

  /*------ Links ------*/
  for (const entry of file.links) {
    const values = {
      aDeviceId: deviceIds.get(entry.a)!,
      aPort: entry.aPort,
      bDeviceId: entry.b === null ? null : deviceIds.get(entry.b)!,
      bLabel: entry.bLabel,
      bPort: entry.bPort,
      kind: entry.kind,
      measureSide: entry.measureSide,
      speedOverrideMbps: entry.speedOverrideMbps,
      members: entry.members,
    };
    await tx
      .insert(link)
      .values(values)
      .onConflictDoUpdate({ target: [link.aDeviceId, link.aPort], set: values });
  }

  /*------ Left Over ------*/
  const ids = [...deviceIds.values()];
  const extraDevices = await tx
    .select({ name: device.name, mgmtIp: device.mgmtIp })
    .from(device)
    .where(ids.length > 0 ? notInArray(device.id, ids) : undefined);
  const inFile = new Set(file.links.map((entry) => `${deviceIds.get(entry.a)} ${entry.aPort}`));
  const allLinks = await tx.select({ aDeviceId: link.aDeviceId, aPort: link.aPort }).from(link);
  const extraLinks = allLinks.filter((row) => !inFile.has(`${row.aDeviceId} ${row.aPort}`)).length;
  return { extraDevices, extraLinks };
});

console.info(
  `Loaded ${path}: ${file.buildings.length} buildings, ${file.devices.length} devices, ${file.links.length} links.`,
);
for (const extra of counts.extraDevices) {
  console.warn(`In the database but not in the file (kept): ${extra.name} ${extra.mgmtIp}`);
}
if (counts.extraLinks > 0) console.warn(`${counts.extraLinks} links in the database but not in the file (kept).`);
await db.$client.end();
