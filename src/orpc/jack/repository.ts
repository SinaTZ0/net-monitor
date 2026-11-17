import { and, asc, desc, eq, gte, inArray, isNotNull, max, ne, sql } from "drizzle-orm";

import {
  area,
  building,
  configVersion,
  device,
  deviceStatus,
  event,
  networkInterface,
  syslogMessage,
  wallJack,
} from "#/db/schema";
import type { Database } from "#/db/client.server";

/*===== Jack Finder Queries =====*/

/** Switches and cores: the devices a wall jack can be patched to. */
const JACK_DEVICE_KINDS = ["switch", "core"];

export async function findBuildings(db: Database) {
  return db
    .select({ id: building.id, name: building.name })
    .from(building)
    .orderBy(asc(building.sort), asc(building.name));
}

export async function findAreas(db: Database) {
  return db
    .select({ id: area.id, buildingId: area.buildingId, name: area.name })
    .from(area)
    .orderBy(asc(area.sort), asc(area.name));
}

/** Every switch and core placed in a building, with its building and floor, for counting. */
export async function findPlacedSwitches(db: Database) {
  return db
    .select({ buildingId: device.buildingId, areaId: device.areaId })
    .from(device)
    .where(and(inArray(device.kind, JACK_DEVICE_KINDS), isNotNull(device.buildingId)));
}

export async function findBuilding({ db, buildingId }: { db: Database; buildingId: number }) {
  const [row] = await db
    .select({ id: building.id, name: building.name })
    .from(building)
    .where(eq(building.id, buildingId));
  return row ?? null;
}

export async function findArea({ db, buildingId, areaId }: { db: Database; buildingId: number; areaId: number }) {
  const [row] = await db
    .select({ id: area.id, name: area.name })
    .from(area)
    .where(and(eq(area.id, areaId), eq(area.buildingId, buildingId)));
  return row ?? null;
}

/** The switches and cores of a building, or of one of its floors, by floor and name. */
export async function findScopeSwitches({
  db,
  buildingId,
  areaId,
}: {
  db: Database;
  buildingId: number;
  areaId?: number;
}) {
  return db
    .select({
      id: device.id,
      name: device.name,
      areaName: area.name,
      state: deviceStatus.state,
      setupMissing: device.setupMissing,
      setupStage: device.setupStage,
    })
    .from(device)
    .leftJoin(area, eq(area.id, device.areaId))
    .leftJoin(deviceStatus, eq(deviceStatus.deviceId, device.id))
    .where(
      and(
        inArray(device.kind, JACK_DEVICE_KINDS),
        eq(device.buildingId, buildingId),
        areaId === undefined ? undefined : eq(device.areaId, areaId),
      ),
    )
    .orderBy(asc(area.sort), asc(device.name));
}

/** When each device's newest syslog line arrived. Uses the `(device_id, received_at)` index. */
export async function findLastSyslog({ db, deviceIds }: { db: Database; deviceIds: number[] }) {
  if (deviceIds.length === 0) return [];
  return db
    .select({ deviceId: syslogMessage.deviceId, at: max(syslogMessage.receivedAt) })
    .from(syslogMessage)
    .where(inArray(syslogMessage.deviceId, deviceIds))
    .groupBy(syslogMessage.deviceId);
}

/** Each device's newest archived running-config. */
export async function findLatestConfigs({ db, deviceIds }: { db: Database; deviceIds: number[] }) {
  if (deviceIds.length === 0) return [];
  return db
    .selectDistinctOn([configVersion.deviceId], { deviceId: configVersion.deviceId, content: configVersion.content })
    .from(configVersion)
    .where(inArray(configVersion.deviceId, deviceIds))
    .orderBy(configVersion.deviceId, desc(configVersion.fetchedAt));
}

/** The ports with a description, per device. */
export async function findDescriptions({ db, deviceIds }: { db: Database; deviceIds: number[] }) {
  if (deviceIds.length === 0) return [];
  return db
    .select({
      deviceId: networkInterface.deviceId,
      port: networkInterface.ifName,
      description: networkInterface.ifAlias,
    })
    .from(networkInterface)
    .where(and(inArray(networkInterface.deviceId, deviceIds), ne(networkInterface.ifAlias, "")));
}

/**
 * Port up/down events of these devices since `since`, newest first, leaving out ports on the map's links (`linkId`)
 * and administrative shutdowns. Uses the `(type, at)` index.
 */
export async function findPortEvents({
  db,
  deviceIds,
  since,
  limit,
}: {
  db: Database;
  deviceIds: number[];
  since: Date;
  limit: number;
}) {
  if (deviceIds.length === 0) return [];
  return db
    .select({ id: event.id, at: event.at, deviceId: event.deviceId, type: event.type, data: event.data })
    .from(event)
    .where(
      and(
        inArray(event.type, ["port_up", "port_down"]),
        gte(event.at, since),
        inArray(event.deviceId, deviceIds),
        sql`(${event.data}->>'linkId') is null`,
        sql`coalesce((${event.data}->>'admin')::boolean, false) = false`,
      ),
    )
    .orderBy(desc(event.at), desc(event.id))
    .limit(limit);
}

/** The IDs of a scope's switches, for the watch's event query. */
export async function findScopeSwitchIds({
  db,
  buildingId,
  areaId,
}: {
  db: Database;
  buildingId: number;
  areaId?: number;
}) {
  const rows = await db
    .select({ id: device.id })
    .from(device)
    .where(
      and(
        inArray(device.kind, JACK_DEVICE_KINDS),
        eq(device.buildingId, buildingId),
        areaId === undefined ? undefined : eq(device.areaId, areaId),
      ),
    );
  return rows.map((row) => row.id);
}

/*===== Wall Jacks =====*/

export async function findJacks({ db, deviceIds }: { db: Database; deviceIds: number[] }) {
  if (deviceIds.length === 0) return [];
  return db
    .select({ deviceId: wallJack.deviceId, port: wallJack.port, label: wallJack.label })
    .from(wallJack)
    .where(inArray(wallJack.deviceId, deviceIds));
}

/** A switch or core by ID, or undefined: only those carry wall jacks. */
export async function findJackDevice({ db, deviceId }: { db: Database; deviceId: number }) {
  const [row] = await db
    .select({ id: device.id })
    .from(device)
    .where(and(eq(device.id, deviceId), inArray(device.kind, JACK_DEVICE_KINDS)));
  return row;
}

/** Names the port's jack, replacing a name it had. */
export async function upsertJack({
  db,
  deviceId,
  port,
  label,
  userId,
}: {
  db: Database;
  deviceId: number;
  port: string;
  label: string;
  userId: string;
}) {
  const values = { deviceId, port, label, namedBy: userId, namedAt: new Date() };
  await db
    .insert(wallJack)
    .values(values)
    .onConflictDoUpdate({ target: [wallJack.deviceId, wallJack.port], set: values });
}

export async function deleteJack({ db, deviceId, port }: { db: Database; deviceId: number; port: string }) {
  await db.delete(wallJack).where(and(eq(wallJack.deviceId, deviceId), eq(wallJack.port, port)));
}
