import { and, asc, count, eq, gte, inArray, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import type { Database } from "#/db/client.server";
import { area, building, device, deviceStatus, event, link, networkInterface } from "#/db/schema";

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
  icon: device.icon,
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

/*===== Link Ports =====*/
/** A link end's port status counts only while its switch answers SNMP: three fast polls, as for traffic. */
const FRESH_PORT_SECONDS = 90;

/**
 * Every end of `linkIds` that has a port on a polled switch: the port's status, the last time it was up, and whether
 * the switch answered SNMP lately (otherwise the status is from before it stopped).
 */
export async function findLinkPorts({ db, linkIds }: { db: Database; linkIds: number[] }) {
  if (linkIds.length === 0) return [];
  const result = await db.execute<{
    link_id: number;
    oper_status: string | null;
    last_up_at: string | null;
    fresh: boolean;
  }>(sql`
    select l.id as link_id, i.oper_status, i.last_up_at,
      coalesce(s.last_snmp_at > now() - make_interval(secs => ${FRESH_PORT_SECONDS}), false) as fresh
    from link l
    cross join lateral (values (l.a_device_id, l.a_port), (l.b_device_id, l.b_port)) e(device_id, port)
    join lateral (
      -- After a reload a port's name can sit on two ifIndexes; the one discovery saw last is the port now.
      select oper_status, last_up_at from interface
      where device_id = e.device_id and if_name = e.port
      order by last_seen_at desc limit 1
    ) i on true
    join device_status s on s.device_id = e.device_id
    where l.id in (${sql.join(
      linkIds.map((id) => sql`${id}`),
      sql`, `,
    )})
  `);
  return result.rows.map((row) => ({
    linkId: row.link_id,
    operStatus: row.oper_status,
    lastUpAt: row.last_up_at === null ? null : new Date(row.last_up_at),
    fresh: row.fresh,
  }));
}

/*===== Activity =====*/
/**
 * Per device, the logins, failed logins (counting each folded attempt) and configuration changes since `since`, left
 * out the monitor's own. Devices with none are missing from the map.
 */
export async function findRecentActivity({ db, deviceIds, since }: { db: Database; deviceIds: number[]; since: Date }) {
  if (deviceIds.length === 0) return new Map<number, { logins: number; failedLogins: number; changes: number }>();
  const rows = await db
    .select({
      deviceId: event.deviceId,
      logins: sql<number>`count(*) filter (where ${event.type} = 'login_success')::int`,
      failedLogins: sql<number>`coalesce(sum(coalesce((${event.data}->>'attempts')::int, 1)) filter (where ${event.type} = 'login_failed'), 0)::int`,
      changes: sql<number>`count(*) filter (where ${event.type} = 'config_changed')::int`,
    })
    .from(event)
    .where(
      and(
        inArray(event.deviceId, deviceIds),
        gte(event.at, since),
        eq(event.isSystem, false),
        inArray(event.type, ["login_success", "login_failed", "config_changed"]),
      ),
    )
    .groupBy(event.deviceId);
  return new Map(
    rows.flatMap((row) =>
      row.deviceId === null
        ? []
        : [[row.deviceId, { logins: row.logins, failedLogins: row.failedLogins, changes: row.changes }] as const],
    ),
  );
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

/**
 * Moves one of the building's devices, onto `areaId` (null: the canvas, off the floors). A device of another building
 * is left alone; the caller checks the area is the building's.
 */
export async function updateDevicePosition({
  db,
  buildingId,
  position,
}: {
  db: Database;
  buildingId: number;
  position: { id: number; areaId: number | null; side: string | null; x: number; y: number };
}): Promise<void> {
  await db
    .update(device)
    .set({ areaId: position.areaId, side: position.side, positionX: position.x, positionY: position.y })
    .where(and(eq(device.id, position.id), eq(device.buildingId, buildingId)));
}

/** Takes the building's devices off the map: no floor, column or position. Other buildings' devices are left alone. */
export async function clearDevicePositions({
  db,
  buildingId,
  ids,
}: {
  db: Database;
  buildingId: number;
  ids: number[];
}): Promise<void> {
  if (ids.length === 0) return;
  await db
    .update(device)
    .set({ areaId: null, side: null, positionX: null, positionY: null })
    .where(and(inArray(device.id, ids), eq(device.buildingId, buildingId)));
}

/*===== Drawn Links =====*/
/** What a drawn link's ends are: their kind and icon decide whether the two may be linked. */
export function findLinkEnds({ db, ids }: { db: Database; ids: number[] }) {
  return db.select({ id: device.id, kind: device.kind, icon: device.icon }).from(device).where(inArray(device.id, ids));
}

/** Whether the switch has a port by that name, as its SNMP walk found it. */
export async function portExists({ db, deviceId, port }: { db: Database; deviceId: number; port: string }) {
  const [row] = await db
    .select({ id: networkInterface.id })
    .from(networkInterface)
    .where(and(eq(networkInterface.deviceId, deviceId), eq(networkInterface.ifName, port)))
    .limit(1);
  return row !== undefined;
}

/**
 * Links an other device to `toDeviceId` in place of the links it had up (those with it as `a`); links to it, from
 * devices behind it when it's a hub, stay.
 */
export function replaceDrawnLink({
  db,
  deviceId,
  toDeviceId,
  port,
}: {
  db: Database;
  deviceId: number;
  toDeviceId: number;
  port: string | null;
}): Promise<number> {
  return db.transaction(async (tx) => {
    await tx.delete(link).where(eq(link.aDeviceId, deviceId));
    const [row] = await tx
      .insert(link)
      .values({ aDeviceId: deviceId, aPort: "", bDeviceId: toDeviceId, bPort: port, kind: "uplink", measureSide: "b" })
      .returning({ id: link.id });
    return row!.id;
  });
}

/** Deletes the link when an other device is at one of its ends. */
export async function deleteDrawnLink({ db, linkId }: { db: Database; linkId: number }): Promise<boolean> {
  const others = db.select({ id: device.id }).from(device).where(eq(device.kind, "other"));
  const removed = await db
    .delete(link)
    .where(and(eq(link.id, linkId), or(inArray(link.aDeviceId, others), inArray(link.bDeviceId, others))))
    .returning({ id: link.id });
  return removed.length > 0;
}
