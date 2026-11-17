import type { Database } from "#/db/client.server";
import type { HostPlace } from "#/orpc/host/contract";
import { findSightings } from "#/orpc/host/repository";
import { portRoles } from "#/orpc/hub/service";

/*===== Where a MAC Is Plugged In =====*/
// Shared by find a host and the IP-conflicts tool (PLAN.md 3.12, items 3 and 4): the access ports the half-hourly
// MAC-table reads saw a MAC on (`mac_seen`), with the switch's place, the port's description and wall jack.

const portKey = (deviceId: number, port: string) => `${deviceId}:${port}`;

/** A read someone asked for hasn't been attempted yet. */
export const isReading = (row: { queuedAt: Date | null; attemptedAt: Date | null }) =>
  row.queuedAt !== null && (row.attemptedAt === null || row.attemptedAt < row.queuedAt);

/**
 * Where each MAC was seen since `since`, the latest place first: the first is where it is (or was last), the rest where
 * it was before. Places that turned out to be uplinks (a trunk, a map link, a CDP switch) are left out, as on the hub
 * finder; a MAC seen on none has no entry.
 */
export async function locateMacs({
  db,
  macs,
  since,
  now = new Date(),
}: {
  db: Database;
  macs: string[];
  since: Date;
  now?: Date;
}): Promise<Map<string, HostPlace[]>> {
  const sightings = await findSightings({ db, macs, since });
  const roles = await portRoles({ db, deviceIds: [...new Set(sightings.map((row) => row.deviceId))], now });

  const placesOf = new Map<string, HostPlace[]>();
  for (const row of sightings) {
    const key = portKey(row.deviceId, row.port);
    if (roles.skipped.has(key)) continue;
    const list = placesOf.get(row.mac) ?? [];
    list.push({
      deviceId: row.deviceId,
      deviceName: row.deviceName,
      buildingId: row.buildingId,
      buildingName: row.buildingName,
      areaName: row.areaName,
      port: row.port,
      vlan: row.vlan,
      description: row.description || null,
      jack: row.jack,
      viaAp: roles.aps.has(key),
      firstSeenAt: row.firstSeenAt,
      lastSeenAt: row.lastSeenAt,
      readAt: row.readAt,
      reading: isReading(row),
    });
    placesOf.set(row.mac, list);
  }
  return placesOf;
}
