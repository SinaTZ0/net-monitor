import { and, asc, count, eq, inArray, ne, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import type { Database } from "#/db/client.server";
import { area, building, device, deviceStatus, link } from "#/db/schema";

/*===== Buildings =====*/
export function findBuildings({ db }: { db: Database }) {
  return db
    .select({ id: building.id, name: building.name })
    .from(building)
    .orderBy(asc(building.sort), asc(building.name));
}

/*===== Campus =====*/
/** Device counts per building, kind and state. A device the collector hasn't seen yet counts as `unknown`. */
export function countDeviceStates({ db }: { db: Database }) {
  return db
    .select({ buildingId: device.buildingId, kind: device.kind, state: deviceStatus.state, count: count() })
    .from(device)
    .leftJoin(deviceStatus, eq(deviceStatus.deviceId, device.id))
    .groupBy(device.buildingId, device.kind, deviceStatus.state);
}

/** Links whose ends are in two different buildings, with both ends' devices and states. */
export function findInterBuildingLinks({ db }: { db: Database }) {
  const aDevice = alias(device, "a_device");
  const bDevice = alias(device, "b_device");
  const aStatus = alias(deviceStatus, "a_status");
  const bStatus = alias(deviceStatus, "b_status");
  return db
    .select({
      id: link.id,
      aDeviceId: aDevice.id,
      aName: aDevice.name,
      aBuildingId: aDevice.buildingId,
      aPort: link.aPort,
      aState: aStatus.state,
      bDeviceId: bDevice.id,
      bName: bDevice.name,
      bBuildingId: bDevice.buildingId,
      bPort: link.bPort,
      bState: bStatus.state,
    })
    .from(link)
    .innerJoin(aDevice, eq(aDevice.id, link.aDeviceId))
    .innerJoin(bDevice, eq(bDevice.id, link.bDeviceId))
    .leftJoin(aStatus, eq(aStatus.deviceId, aDevice.id))
    .leftJoin(bStatus, eq(bStatus.deviceId, bDevice.id))
    .where(ne(aDevice.buildingId, bDevice.buildingId))
    .orderBy(asc(link.id));
}

/*===== Snapshot =====*/
export function findAreas({ db, buildingId }: { db: Database; buildingId: number }) {
  return db
    .select({
      id: area.id,
      name: area.name,
      kind: area.kind,
      sort: area.sort,
      x: area.positionX,
      y: area.positionY,
      width: area.width,
      height: area.height,
    })
    .from(area)
    .where(eq(area.buildingId, buildingId))
    .orderBy(asc(area.sort), asc(area.name));
}

const deviceColumns = {
  id: device.id,
  name: device.name,
  kind: device.kind,
  mgmtIp: device.mgmtIp,
  buildingId: device.buildingId,
  areaId: device.areaId,
  side: device.side,
  parentDeviceId: device.parentDeviceId,
  model: device.model,
  osVersion: device.osVersion,
  x: device.positionX,
  y: device.positionY,
  state: deviceStatus.state,
  since: deviceStatus.since,
  rttMs: deviceStatus.rttMs,
  lastPingAt: deviceStatus.lastPingAt,
};

/** The devices of a building, with their states. */
export function findBuildingDevices({ db, buildingId }: { db: Database; buildingId: number }) {
  return db
    .select(deviceColumns)
    .from(device)
    .leftJoin(deviceStatus, eq(deviceStatus.deviceId, device.id))
    .where(eq(device.buildingId, buildingId))
    .orderBy(asc(device.name));
}

export function findDevicesByIds({ db, ids }: { db: Database; ids: number[] }) {
  return db
    .select(deviceColumns)
    .from(device)
    .leftJoin(deviceStatus, eq(deviceStatus.deviceId, device.id))
    .where(inArray(device.id, ids));
}

/** The links with at least one end among `deviceIds`. */
export function findLinksOf({ db, deviceIds }: { db: Database; deviceIds: number[] }) {
  return db
    .select({
      id: link.id,
      aDeviceId: link.aDeviceId,
      aPort: link.aPort,
      bDeviceId: link.bDeviceId,
      bLabel: link.bLabel,
      bPort: link.bPort,
      kind: link.kind,
      members: link.members,
    })
    .from(link)
    .where(or(inArray(link.aDeviceId, deviceIds), inArray(link.bDeviceId, deviceIds)))
    .orderBy(asc(link.id));
}

/*===== Positions =====*/
/** Moves one of the building's areas; an area of another building is left alone. */
export async function updateAreaBox({
  db,
  buildingId,
  box,
}: {
  db: Database;
  buildingId: number;
  box: { id: number; x: number; y: number; width: number; height: number };
}): Promise<void> {
  await db
    .update(area)
    .set({ positionX: box.x, positionY: box.y, width: box.width, height: box.height })
    .where(and(eq(area.id, box.id), eq(area.buildingId, buildingId)));
}

/** Moves one of the building's devices; a device of another building is left alone. */
export async function updateDevicePosition({
  db,
  buildingId,
  position,
}: {
  db: Database;
  buildingId: number;
  position: { id: number; x: number; y: number };
}): Promise<void> {
  await db
    .update(device)
    .set({ positionX: position.x, positionY: position.y })
    .where(and(eq(device.id, position.id), eq(device.buildingId, buildingId)));
}
