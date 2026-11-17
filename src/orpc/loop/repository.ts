import { and, asc, desc, eq, gte, inArray, or } from "drizzle-orm";

import { area, building, device, deviceStatus, event, link, syslogMessage } from "#/db/schema";
import type { Database } from "#/db/client.server";

/*===== Loop Page Queries =====*/

/** Switches and cores: the devices that log MAC flaps. */
const LOOP_DEVICE_KINDS = ["switch", "core"];

/** Events of one type since `from`, newest first, with the address that sent the line. Uses the `(type, at)` index. */
export async function findEventsOfType({
  db,
  type,
  from,
  limit,
}: {
  db: Database;
  type: "mac_flap" | "ip_duplicate";
  from: Date;
  limit: number;
}) {
  return db
    .select({
      id: event.id,
      at: event.at,
      deviceId: event.deviceId,
      data: event.data,
      sourceIp: syslogMessage.sourceIp,
    })
    .from(event)
    .leftJoin(syslogMessage, eq(syslogMessage.id, event.syslogMessageId))
    .where(and(eq(event.type, type), gte(event.at, from)))
    .orderBy(desc(event.at), desc(event.id))
    .limit(limit);
}

/** Every switch and core, with its place and what decides whether its lines reach the monitor. */
export async function findLoopSwitches(db: Database) {
  return db
    .select({
      id: device.id,
      name: device.name,
      buildingName: building.name,
      areaName: area.name,
      state: deviceStatus.state,
      setupMissing: device.setupMissing,
      setupStage: device.setupStage,
    })
    .from(device)
    .leftJoin(building, eq(building.id, device.buildingId))
    .leftJoin(area, eq(area.id, device.areaId))
    .leftJoin(deviceStatus, eq(deviceStatus.deviceId, device.id))
    .where(inArray(device.kind, LOOP_DEVICE_KINDS))
    .orderBy(asc(building.sort), asc(area.sort), asc(device.name));
}

/**
 * The map's links at these devices, one row per end port (a port-channel's member ports too), with the name of what
 * is at the other end.
 */
export async function findLinkEnds({ db, deviceIds }: { db: Database; deviceIds: number[] }) {
  if (deviceIds.length === 0) return [];
  const rows = await db
    .select({
      aDeviceId: link.aDeviceId,
      aPort: link.aPort,
      bDeviceId: link.bDeviceId,
      bPort: link.bPort,
      bLabel: link.bLabel,
      members: link.members,
    })
    .from(link)
    .where(or(inArray(link.aDeviceId, deviceIds), inArray(link.bDeviceId, deviceIds)));
  const ids = [...new Set(rows.flatMap((row) => [row.aDeviceId, ...(row.bDeviceId === null ? [] : [row.bDeviceId])]))];
  const names = new Map(
    ids.length === 0
      ? []
      : (await db.select({ id: device.id, name: device.name }).from(device).where(inArray(device.id, ids))).map(
          (row) => [row.id, row.name],
        ),
  );
  return rows.flatMap((row) => {
    const bName = row.bDeviceId === null ? (row.bLabel ?? "") : (names.get(row.bDeviceId) ?? "");
    const aEnds = [row.aPort, ...(row.members?.a ?? [])].map((port) => ({
      deviceId: row.aDeviceId,
      port,
      to: bName,
    }));
    const bEnds =
      row.bDeviceId === null
        ? []
        : [row.bPort, ...(row.members?.b ?? [])].flatMap((port) =>
            port ? [{ deviceId: row.bDeviceId!, port, to: names.get(row.aDeviceId) ?? "" }] : [],
          );
    return [...aEnds, ...bEnds];
  });
}
