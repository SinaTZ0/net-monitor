import { and, asc, eq, gte, inArray, or, sql } from "drizzle-orm";

import type { Database } from "#/db/client.server";
import { area, building, device, deviceStatus, networkInterface, trafficSample, wallJack } from "#/db/schema";

/*===== Port Tools Queries =====*/

/** Switches and cores: the devices with access ports. */
const SWITCH_KINDS = ["switch", "core"];

/** Every switch and core with its place, state and added time, by building, floor and name. */
export async function findSwitches({ db }: { db: Database }) {
  return db
    .select({
      id: device.id,
      name: device.name,
      buildingId: device.buildingId,
      buildingName: building.name,
      areaName: area.name,
      state: deviceStatus.state,
      createdAt: device.createdAt,
    })
    .from(device)
    .leftJoin(building, eq(building.id, device.buildingId))
    .leftJoin(area, eq(area.id, device.areaId))
    .leftJoin(deviceStatus, eq(deviceStatus.deviceId, device.id))
    .where(inArray(device.kind, SWITCH_KINDS))
    .orderBy(asc(building.sort), asc(building.name), asc(area.sort), asc(device.name));
}

/** The ports SNMP found on these devices, with their state and the last poll that read them up. */
export async function findPorts({ db, deviceIds }: { db: Database; deviceIds: number[] }) {
  if (deviceIds.length === 0) return [];
  return db
    .select({
      deviceId: networkInterface.deviceId,
      port: networkInterface.ifName,
      description: networkInterface.ifAlias,
      operStatus: networkInterface.operStatus,
      lastUpAt: networkInterface.lastUpAt,
      lastSeenAt: networkInterface.lastSeenAt,
    })
    .from(networkInterface)
    .where(inArray(networkInterface.deviceId, deviceIds));
}

/** The wall jacks named on these devices' ports. */
export async function findJacks({ db, deviceIds }: { db: Database; deviceIds: number[] }) {
  if (deviceIds.length === 0) return [];
  return db
    .select({ deviceId: wallJack.deviceId, port: wallJack.port, label: wallJack.label })
    .from(wallJack)
    .where(inArray(wallJack.deviceId, deviceIds));
}

/*===== Errors =====*/

/**
 * Per port, the errors counted since `since`: only the polls that found some, through the `ts` index, so a week of
 * samples isn't read whole. `hourAgo` splits off the errors still happening.
 */
export async function findErrorTotals({ db, since, hourAgo }: { db: Database; since: Date; hourAgo: Date }) {
  return db
    .select({
      interfaceId: trafficSample.interfaceId,
      inErrors: sql<number>`coalesce(sum(${trafficSample.inErr}), 0)::int`,
      outErrors: sql<number>`coalesce(sum(${trafficSample.outErr}), 0)::int`,
      lastHourErrors: sql<number>`coalesce(sum(coalesce(${trafficSample.inErr}, 0) + coalesce(${trafficSample.outErr}, 0)) filter (where ${trafficSample.ts} >= ${hourAgo}), 0)::int`,
      polls: sql<number>`count(*)::int`,
      firstAt: sql<Date>`min(${trafficSample.ts})`.mapWith(trafficSample.ts),
      lastAt: sql<Date>`max(${trafficSample.ts})`.mapWith(trafficSample.ts),
    })
    .from(trafficSample)
    .where(and(gte(trafficSample.ts, since), or(sql`${trafficSample.inErr} > 0`, sql`${trafficSample.outErr} > 0`)))
    .groupBy(trafficSample.interfaceId);
}

/** A gap longer than this between two polls of a port isn't counted as traffic: the collector was off. */
const MAX_POLL_GAP_SECONDS = 900;

/**
 * Bytes each of these ports moved since `since`, both ways: every poll's rates times the time since the poll before
 * it. An estimate (the rates are averages over each interval), close enough to weigh errors against traffic.
 */
export async function findTrafficBytes({
  db,
  interfaceIds,
  since,
}: {
  db: Database;
  interfaceIds: number[];
  since: Date;
}): Promise<Map<number, number>> {
  if (interfaceIds.length === 0) return new Map();
  const rows = await db.execute<{ interface_id: number; bytes: string | null }>(sql`
    select interface_id, sum((in_bps + out_bps) * seconds / 8) as bytes
    from (
      select ${trafficSample.interfaceId} as interface_id, ${trafficSample.inBps} as in_bps,
        ${trafficSample.outBps} as out_bps,
        extract(epoch from ${trafficSample.ts} - lag(${trafficSample.ts}) over (
          partition by ${trafficSample.interfaceId} order by ${trafficSample.ts}
        )) as seconds
      from ${trafficSample}
      where ${inArray(trafficSample.interfaceId, interfaceIds)} and ${gte(trafficSample.ts, since)}
    ) as polls
    where seconds is not null and seconds <= ${MAX_POLL_GAP_SECONDS}
    group by interface_id
  `);
  return new Map(rows.rows.map((row) => [Number(row.interface_id), Number(row.bytes ?? 0)]));
}

/** The ports behind these interface IDs, with their switch. */
export async function findInterfaces({ db, interfaceIds }: { db: Database; interfaceIds: number[] }) {
  if (interfaceIds.length === 0) return [];
  return db
    .select({
      id: networkInterface.id,
      deviceId: networkInterface.deviceId,
      deviceName: device.name,
      port: networkInterface.ifName,
      description: networkInterface.ifAlias,
      operStatus: networkInterface.operStatus,
    })
    .from(networkInterface)
    .innerJoin(device, eq(device.id, networkInterface.deviceId))
    .where(and(inArray(networkInterface.id, interfaceIds), inArray(device.kind, SWITCH_KINDS)));
}
