import { and, asc, eq, gte, inArray, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import type { Database } from "#/db/client.server";
import {
  area,
  building,
  cdpNeighbor,
  device,
  hubNote,
  link,
  macPort,
  macRead,
  networkInterface,
  wallJack,
} from "#/db/schema";
import type { PortMac } from "#/db/schema";

/*===== Hub Finder Queries =====*/

/** Switches and cores: the devices with access ports. */
const HUB_DEVICE_KINDS = ["switch", "core"];

/** The switches and cores whose SSH the monitor uses, with their place and last read, by building, floor and name. */
export async function findHubSwitches({ db }: { db: Database }) {
  return db
    .select({
      id: device.id,
      name: device.name,
      buildingId: device.buildingId,
      buildingName: building.name,
      areaName: area.name,
      queuedAt: macRead.queuedAt,
      attemptedAt: macRead.attemptedAt,
      readAt: macRead.readAt,
      error: macRead.error,
    })
    .from(device)
    .leftJoin(building, eq(building.id, device.buildingId))
    .leftJoin(area, eq(area.id, device.areaId))
    .leftJoin(macRead, eq(macRead.deviceId, device.id))
    .where(and(inArray(device.kind, HUB_DEVICE_KINDS), eq(device.sshEnabled, true)))
    .orderBy(asc(building.sort), asc(area.sort), asc(device.name));
}

/** The IDs of the switches a read covers: one building's, or all of them. */
export async function findHubSwitchIds({ db, buildingId }: { db: Database; buildingId?: number }) {
  const rows = await db
    .select({ id: device.id })
    .from(device)
    .where(
      and(
        inArray(device.kind, HUB_DEVICE_KINDS),
        eq(device.sshEnabled, true),
        buildingId === undefined ? undefined : eq(device.buildingId, buildingId),
      ),
    )
    .orderBy(device.id);
  return rows.map((row) => row.id);
}

/** A switch or core by ID, with what a read needs; undefined for another kind of device or none. */
export async function findHubDevice({ db, deviceId }: { db: Database; deviceId: number }) {
  const [row] = await db
    .select({ id: device.id, mgmtIp: device.mgmtIp, sshEnabled: device.sshEnabled })
    .from(device)
    .where(and(eq(device.id, deviceId), inArray(device.kind, HUB_DEVICE_KINDS)));
  return row;
}

/** Ports with more than one MAC seen since `since`, most recent first. */
export async function findMacPorts({ db, since }: { db: Database; since: Date }) {
  return db
    .select({
      deviceId: macPort.deviceId,
      port: macPort.port,
      macs: macPort.macs,
      readAt: macPort.readAt,
      peakMacs: macPort.peakMacs,
      peakAt: macPort.peakAt,
      firstSeenAt: macPort.firstSeenAt,
      lastSeenAt: macPort.lastSeenAt,
      description: networkInterface.ifAlias,
      jack: wallJack.label,
      note: hubNote.note,
      notedAt: hubNote.notedAt,
    })
    .from(macPort)
    .leftJoin(
      networkInterface,
      and(eq(networkInterface.deviceId, macPort.deviceId), eq(networkInterface.ifName, macPort.port)),
    )
    .leftJoin(wallJack, and(eq(wallJack.deviceId, macPort.deviceId), eq(wallJack.port, macPort.port)))
    .leftJoin(hubNote, and(eq(hubNote.deviceId, macPort.deviceId), eq(hubNote.port, macPort.port)))
    .where(gte(macPort.lastSeenAt, since));
}

/*===== What a Port Is =====*/

/**
 * Every link end on these devices, with the link's kind and the device at its far end (`far`: null for a link that
 * leaves what is monitored). The far end says what the port has behind it: a switch, or an other device such as a hub
 * or an access point.
 */
export async function findLinkPorts({ db, deviceIds }: { db: Database; deviceIds: number[] }) {
  if (deviceIds.length === 0) return [];
  const aEnd = alias(device, "a_end");
  const bEnd = alias(device, "b_end");
  const rows = await db
    .select({
      aDeviceId: link.aDeviceId,
      aPort: link.aPort,
      bDeviceId: link.bDeviceId,
      bPort: link.bPort,
      kind: link.kind,
      members: link.members,
      aKind: aEnd.kind,
      aIcon: aEnd.icon,
      bKind: bEnd.kind,
      bIcon: bEnd.icon,
    })
    .from(link)
    .innerJoin(aEnd, eq(aEnd.id, link.aDeviceId))
    .leftJoin(bEnd, eq(bEnd.id, link.bDeviceId))
    .where(or(inArray(link.aDeviceId, deviceIds), inArray(link.bDeviceId, deviceIds)));
  return rows.flatMap((row) => {
    const atA = { kind: row.aKind, icon: row.aIcon };
    const atB = row.bKind === null ? null : { kind: row.bKind, icon: row.bIcon };
    return [
      ...[row.aPort, ...(row.members?.a ?? [])].map((port) => ({
        deviceId: row.aDeviceId,
        port,
        kind: row.kind,
        far: atB,
      })),
      ...(row.bDeviceId === null
        ? []
        : [row.bPort, ...(row.members?.b ?? [])].flatMap((port) =>
            port ? [{ deviceId: row.bDeviceId!, port, kind: row.kind, far: atA }] : [],
          )),
    ];
  });
}

/** What CDP reported on each port of these devices in the last month (switches, phones, access points). */
export async function findCdpPorts({ db, deviceIds, since }: { db: Database; deviceIds: number[]; since: Date }) {
  if (deviceIds.length === 0) return [];
  return db
    .select({ deviceId: cdpNeighbor.deviceId, port: cdpNeighbor.localPort, platform: cdpNeighbor.remotePlatform })
    .from(cdpNeighbor)
    .where(and(inArray(cdpNeighbor.deviceId, deviceIds), gte(cdpNeighbor.lastSeenAt, since)));
}

/*===== Saving a Read =====*/

export async function findDeviceMacPorts({ db, deviceId }: { db: Database; deviceId: number }) {
  return db.select().from(macPort).where(eq(macPort.deviceId, deviceId));
}

/** A port's first sighting, or one after it went unseen for longer than the window: everything starts over. */
export async function startMacPort({
  db,
  deviceId,
  port,
  macs,
  at,
}: {
  db: Database;
  deviceId: number;
  port: string;
  macs: PortMac[];
  at: Date;
}) {
  const values = { deviceId, port, macs, readAt: at, peakMacs: macs, peakAt: at, firstSeenAt: at, lastSeenAt: at };
  await db
    .insert(macPort)
    .values(values)
    .onConflictDoUpdate({ target: [macPort.deviceId, macPort.port], set: values });
}

/** Another read of a port already listed; `seen` when it still holds more than one MAC, `peak` when it holds most. */
export async function updateMacPort({
  db,
  id,
  macs,
  at,
  seen,
  peak,
}: {
  db: Database;
  id: number;
  macs: PortMac[];
  at: Date;
  seen: boolean;
  peak: boolean;
}) {
  await db
    .update(macPort)
    .set({
      macs,
      readAt: at,
      ...(seen ? { lastSeenAt: at } : {}),
      ...(peak ? { peakMacs: macs, peakAt: at } : {}),
    })
    .where(eq(macPort.id, id));
}

export async function deleteMacPorts({ db, ids }: { db: Database; ids: number[] }) {
  if (ids.length === 0) return;
  await db.delete(macPort).where(inArray(macPort.id, ids));
}

/** Records a read's outcome; `error` null for one that worked. */
export async function saveMacRead({
  db,
  deviceId,
  at,
  error,
}: {
  db: Database;
  deviceId: number;
  at: Date;
  error: string | null;
}) {
  const values = { deviceId, attemptedAt: at, error, ...(error === null ? { readAt: at } : {}) };
  await db.insert(macRead).values(values).onConflictDoUpdate({ target: macRead.deviceId, set: values });
}

/** Marks reads as asked for, so the page shows them running until each is attempted. */
export async function markMacReadsQueued({ db, deviceIds, at }: { db: Database; deviceIds: number[]; at: Date }) {
  if (deviceIds.length === 0) return;
  await db
    .insert(macRead)
    .values(deviceIds.map((deviceId) => ({ deviceId, queuedAt: at })))
    .onConflictDoUpdate({ target: macRead.deviceId, set: { queuedAt: at } });
}

/*===== Notes =====*/

export async function upsertHubNote({
  db,
  deviceId,
  port,
  note,
  userId,
}: {
  db: Database;
  deviceId: number;
  port: string;
  note: string;
  userId: string;
}) {
  const values = { deviceId, port, note, notedBy: userId, notedAt: new Date() };
  await db
    .insert(hubNote)
    .values(values)
    .onConflictDoUpdate({ target: [hubNote.deviceId, hubNote.port], set: values });
}

export async function deleteHubNote({ db, deviceId, port }: { db: Database; deviceId: number; port: string }) {
  await db.delete(hubNote).where(and(eq(hubNote.deviceId, deviceId), eq(hubNote.port, port)));
}
