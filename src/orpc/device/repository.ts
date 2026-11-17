import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import type { Database } from "#/db/client.server";
import { area, building, device, deviceStatus, event, link } from "#/db/schema";

/*===== Devices =====*/
export async function findDeviceNames({ db }: { db: Database }) {
  return db.select({ id: device.id, name: device.name, kind: device.kind }).from(device).orderBy(device.name);
}

/** Every device with its building, floor and state, by building and name. */
export function findDeviceRows({ db }: { db: Database }) {
  return (
    db
      .select({
        id: device.id,
        name: device.name,
        kind: device.kind,
        mgmtIp: device.mgmtIp,
        model: device.model,
        buildingId: device.buildingId,
        buildingName: building.name,
        areaName: area.name,
        state: deviceStatus.state,
        since: deviceStatus.since,
        missing: device.setupMissing,
        sshEnabled: device.sshEnabled,
        setupStage: device.setupStage,
        icon: device.icon,
      })
      .from(device)
      .leftJoin(building, eq(building.id, device.buildingId))
      .leftJoin(area, eq(area.id, device.areaId))
      .leftJoin(deviceStatus, eq(deviceStatus.deviceId, device.id))
      // Not in a building yet first: most likely just added.
      .orderBy(sql`${building.name} asc nulls first`, asc(device.name))
  );
}

/*===== Device =====*/
export async function findDeviceSummary({ db, deviceId }: { db: Database; deviceId: number }) {
  const [row] = await db
    .select({
      id: device.id,
      name: device.name,
      kind: device.kind,
      mgmtIp: device.mgmtIp,
      model: device.model,
      osVersion: device.osVersion,
      buildingId: device.buildingId,
      buildingName: building.name,
      areaName: area.name,
      side: device.side,
      notes: device.notes,
      snmpEnabled: device.snmpEnabled,
      icon: device.icon,
      setupStage: device.setupStage,
      parentDeviceId: device.parentDeviceId,
      state: deviceStatus.state,
      since: deviceStatus.since,
      rttMs: deviceStatus.rttMs,
      lastPingAt: deviceStatus.lastPingAt,
      lastSnmpAt: deviceStatus.lastSnmpAt,
      uptimeSeconds: deviceStatus.sysUptimeSeconds,
    })
    .from(device)
    .leftJoin(building, eq(building.id, device.buildingId))
    .leftJoin(area, eq(area.id, device.areaId))
    .leftJoin(deviceStatus, eq(deviceStatus.deviceId, device.id))
    .where(eq(device.id, deviceId));
  return row ?? null;
}

/*===== Ports =====*/
export type PortRow = {
  id: number;
  ifIndex: number;
  name: string;
  alias: string;
  speedMbps: number | null;
  operStatus: string | null;
  inBps: number | null;
  outBps: number | null;
  errors24h: number;
};

/**
 * The device's ports as its last discovery found them (a name left on an old ifIndex after a reload is skipped), each
 * with its latest sample of the last 10 minutes and its errors over the last day.
 */
export async function findPorts({ db, deviceId }: { db: Database; deviceId: number }): Promise<PortRow[]> {
  const result = await db.execute<{
    id: number;
    if_index: number;
    if_name: string;
    if_alias: string;
    speed_mbps: number | null;
    oper_status: string | null;
    in_bps: string | null;
    out_bps: string | null;
    errors_24h: string | null;
  }>(sql`
    select distinct on (i.if_name)
      i.id, i.if_index, i.if_name, i.if_alias, i.speed_mbps, i.oper_status, s.in_bps, s.out_bps, e.errors_24h
    from interface i
    left join lateral (
      select in_bps, out_bps from traffic_sample
      where interface_id = i.id and ts > now() - interval '10 minutes'
      order by ts desc limit 1
    ) s on true
    left join lateral (
      select sum(coalesce(in_err, 0) + coalesce(out_err, 0)) as errors_24h from traffic_sample
      where interface_id = i.id and ts > now() - interval '24 hours'
    ) e on true
    where i.device_id = ${deviceId}
    order by i.if_name, i.last_seen_at desc
  `);
  return result.rows.map((row) => ({
    id: row.id,
    ifIndex: row.if_index,
    name: row.if_name,
    alias: row.if_alias,
    speedMbps: row.speed_mbps,
    operStatus: row.oper_status,
    inBps: row.in_bps === null ? null : Number(row.in_bps),
    outBps: row.out_bps === null ? null : Number(row.out_bps),
    errors24h: Number(row.errors_24h ?? 0),
  }));
}

/*===== Links =====*/
/** The device's links, each with the far end's name. */
export function findDeviceLinks({ db, deviceId }: { db: Database; deviceId: number }) {
  const aDevice = alias(device, "a_device");
  const bDevice = alias(device, "b_device");
  return db
    .select({
      id: link.id,
      aDeviceId: link.aDeviceId,
      aName: aDevice.name,
      aPort: link.aPort,
      bDeviceId: link.bDeviceId,
      bName: bDevice.name,
      bLabel: link.bLabel,
      bPort: link.bPort,
      members: link.members,
    })
    .from(link)
    .innerJoin(aDevice, eq(aDevice.id, link.aDeviceId))
    .leftJoin(bDevice, eq(bDevice.id, link.bDeviceId))
    .where(or(eq(link.aDeviceId, deviceId), eq(link.bDeviceId, deviceId)));
}

/*===== Events =====*/
export function findRecentEvents({ db, deviceId, limit }: { db: Database; deviceId: number; limit: number }) {
  return db
    .select({
      id: event.id,
      at: event.at,
      type: event.type,
      actorUser: event.actorUser,
      actorIp: event.actorIp,
      data: event.data,
    })
    .from(event)
    .where(eq(event.deviceId, deviceId))
    .orderBy(desc(event.at))
    .limit(limit);
}

/*===== Adding a Device =====*/
/** Every building and its floors, in the map's order, and every device: what the add form offers. */
export async function findFormOptions({ db }: { db: Database }) {
  const [buildings, areas, devices] = await Promise.all([
    db.select({ id: building.id, name: building.name }).from(building).orderBy(asc(building.sort), asc(building.name)),
    db
      .select({ id: area.id, name: area.name, buildingId: area.buildingId })
      .from(area)
      .orderBy(asc(area.sort), asc(area.name)),
    db
      .select({ id: device.id, name: device.name, kind: device.kind, buildingId: device.buildingId })
      .from(device)
      .orderBy(asc(device.name)),
  ]);
  return { buildings, areas, devices };
}

export async function buildingExists({ db, buildingId }: { db: Database; buildingId: number }): Promise<boolean> {
  const [row] = await db.select({ id: building.id }).from(building).where(eq(building.id, buildingId));
  return row !== undefined;
}

/** Whether the area is one of the building's. */
export async function areaInBuilding({
  db,
  areaId,
  buildingId,
}: {
  db: Database;
  areaId: number;
  buildingId: number;
}): Promise<boolean> {
  const [row] = await db
    .select({ id: area.id })
    .from(area)
    .where(and(eq(area.id, areaId), eq(area.buildingId, buildingId)));
  return row !== undefined;
}

export async function deviceExists({ db, deviceId }: { db: Database; deviceId: number }): Promise<boolean> {
  const [row] = await db.select({ id: device.id }).from(device).where(eq(device.id, deviceId));
  return row !== undefined;
}

/** The device that has this management address, if any. */
export async function findDeviceByIp({ db, mgmtIp }: { db: Database; mgmtIp: string }) {
  const [row] = await db
    .select({ id: device.id, name: device.name, setupStage: device.setupStage })
    .from(device)
    .where(eq(device.mgmtIp, mgmtIp));
  return row ?? null;
}

/** The devices that have one of `addresses`, by address. */
export async function findDevicesByIps({ db, addresses }: { db: Database; addresses: string[] }) {
  if (addresses.length === 0) return new Map<string, { id: number; name: string }>();
  const rows = await db
    .select({ id: device.id, name: device.name, mgmtIp: device.mgmtIp })
    .from(device)
    .where(inArray(device.mgmtIp, addresses));
  return new Map(rows.map(({ mgmtIp, ...row }) => [mgmtIp, row]));
}

export async function insertDevice({ db, values }: { db: Database; values: typeof device.$inferInsert }) {
  const [row] = await db.insert(device).values(values).returning({ id: device.id });
  return row;
}

/** Takes back a device just added, before anything watched it: its fetch record and backup go with it. */
export async function deleteDevice({ db, deviceId }: { db: Database; deviceId: number }): Promise<void> {
  await db.delete(device).where(eq(device.id, deviceId));
}

/*===== Group Actions =====*/
/** Removes the devices; the rows that hang off them go too (the schema's cascades). */
export async function deleteDevices({ db, deviceIds }: { db: Database; deviceIds: number[] }): Promise<number> {
  const rows = await db.delete(device).where(inArray(device.id, deviceIds)).returning({ id: device.id });
  return rows.length;
}

/**
 * Puts the devices in a building and floor. One whose floor changes loses its place
 * and side on the map, which were relative to the old floor's box, so the map lays it out again.
 */
export async function updatePlacement({
  db,
  deviceIds,
  buildingId,
  areaId,
}: {
  db: Database;
  deviceIds: number[];
  buildingId: number;
  areaId: number | null;
}): Promise<number> {
  const floorChanged = sql`${device.areaId} is distinct from ${areaId}`;
  const rows = await db
    .update(device)
    .set({
      buildingId,
      areaId,
      positionX: sql`case when ${floorChanged} then null else ${device.positionX} end`,
      positionY: sql`case when ${floorChanged} then null else ${device.positionY} end`,
      side: sql`case when ${floorChanged} then null else ${device.side} end`,
    })
    .where(inArray(device.id, deviceIds))
    .returning({ id: device.id });
  return rows.length;
}

/*===== Editing a Device =====*/
/** The fields the edit sheet changes, and where the device is, which it only shows. */
export async function findEditableDevice({ db, deviceId }: { db: Database; deviceId: number }) {
  const parent = alias(device, "parent");
  const [row] = await db
    .select({
      id: device.id,
      name: device.name,
      kind: device.kind,
      mgmtIp: device.mgmtIp,
      model: device.model,
      buildingName: building.name,
      areaName: area.name,
      parentName: parent.name,
      icon: device.icon,
    })
    .from(device)
    .leftJoin(building, eq(building.id, device.buildingId))
    .leftJoin(area, eq(area.id, device.areaId))
    .leftJoin(parent, eq(parent.id, device.parentDeviceId))
    .where(eq(device.id, deviceId));
  return row ?? null;
}

export async function updateDeviceFields({
  db,
  deviceId,
  values,
}: {
  db: Database;
  deviceId: number;
  values: Pick<typeof device.$inferInsert, "kind" | "mgmtIp" | "name" | "model" | "icon">;
}): Promise<void> {
  await db.update(device).set(values).where(eq(device.id, deviceId));
}

/*===== The Add Flow =====*/
/**
 * Sets where an unfinished switch's add flow is (`device.setup_stage`), and its kind when given. Null marks it
 * finished. Returns whether the device exists.
 */
export async function updateSetupStage({
  db,
  deviceId,
  stage,
  kind,
}: {
  db: Database;
  deviceId: number;
  stage: string | null;
  kind?: string;
}): Promise<boolean> {
  const rows = await db
    .update(device)
    .set({ setupStage: stage, ...(kind ? { kind } : {}) })
    .where(eq(device.id, deviceId))
    .returning({ id: device.id });
  return rows.length > 0;
}
