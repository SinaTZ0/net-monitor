import { and, asc, count, eq, gte } from "drizzle-orm";

import type { Database } from "#/db/client.server";
import { area, building, device, syslogMessage } from "#/db/schema";

/*===== Devices =====*/
/** The devices waiting for setup, oldest first. */
export function findWaitingDevices({ db }: { db: Database }) {
  return db
    .select({
      id: device.id,
      name: device.name,
      mgmtIp: device.mgmtIp,
      kind: device.kind,
      buildingId: device.buildingId,
      buildingName: building.name,
      areaName: area.name,
      createdAt: device.createdAt,
    })
    .from(device)
    .innerJoin(building, eq(building.id, device.buildingId))
    .leftJoin(area, eq(area.id, device.areaId))
    .where(eq(device.pending, true))
    .orderBy(asc(device.createdAt), asc(device.id));
}

export async function findSetupDevice({ db, deviceId }: { db: Database; deviceId: number }) {
  const [row] = await db
    .select({
      id: device.id,
      name: device.name,
      mgmtIp: device.mgmtIp,
      kind: device.kind,
      buildingName: building.name,
      pending: device.pending,
      model: device.model,
      osVersion: device.osVersion,
      serial: device.serial,
    })
    .from(device)
    .innerJoin(building, eq(building.id, device.buildingId))
    .where(eq(device.id, deviceId));
  return row;
}

/** What `show version` said; a value the switch didn't print keeps the one there. */
export async function saveDeviceFacts({
  db,
  deviceId,
  facts,
}: {
  db: Database;
  deviceId: number;
  facts: { model: string | null; osVersion: string | null; serial: string | null };
}): Promise<void> {
  const values = Object.fromEntries(Object.entries(facts).filter(([, value]) => value !== null));
  if (Object.keys(values).length === 0) return;
  await db.update(device).set(values).where(eq(device.id, deviceId));
}

/** Monitoring starts: pinged from the next round, read over SSH, and polled over SNMP when it has the user. */
export async function activateDevice({
  db,
  deviceId,
  snmp,
}: {
  db: Database;
  deviceId: number;
  snmp: boolean;
}): Promise<boolean> {
  const rows = await db
    .update(device)
    .set({ pending: false, sshEnabled: true, snmpEnabled: snmp })
    .where(eq(device.id, deviceId))
    .returning({ id: device.id });
  return rows.length > 0;
}

/*===== Syslog =====*/
/** How many messages the collector matched to the device since `since`. */
export async function countSyslogSince({
  db,
  deviceId,
  since,
}: {
  db: Database;
  deviceId: number;
  since: Date;
}): Promise<number> {
  const [row] = await db
    .select({ count: count() })
    .from(syslogMessage)
    .where(and(eq(syslogMessage.deviceId, deviceId), gte(syslogMessage.receivedAt, since)));
  return row?.count ?? 0;
}
