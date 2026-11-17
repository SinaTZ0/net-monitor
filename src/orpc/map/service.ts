import type { Database } from "#/db/client.server";
import type { DeviceState } from "#/lib/network-constants";
import type { Campus, MapSnapshot, SavePositionsInput, StateCounts } from "#/orpc/map/contract";
import { linkState } from "#/orpc/map/link-state";
import type { LinkPortReading } from "#/orpc/map/link-state";
import { toMapArea, toMapDevice, toMapLink } from "#/orpc/map/mapper";
import {
  clearDevicePositions,
  countDeviceStates,
  findAreas,
  findBuildingDevices,
  findBuildings,
  findDevicesByIds,
  findInterBuildingLinks,
  findLinkPorts,
  findLinksOf,
  findRecentActivity,
  updateAreaBox,
  updateDevicePosition,
} from "#/orpc/map/repository";
import { readLatestLinkTraffic } from "#/orpc/traffic/service";

/** A node's badges count what happened this long ago and since (PLAN.md 3.7: "logins or changes in the last hour"). */
const ACTIVITY_WINDOW_MS = 60 * 60_000;

/*===== Campus =====*/
function emptyCounts(): StateCounts {
  return { unknown: 0, up: 0, down: 0, unreachable: 0, degraded: 0 };
}

/** Every building's health in numbers, and the links between buildings (PLAN.md 3.7, the `/` campus view). */
export async function readCampus({ db }: { db: Database }): Promise<Campus> {
  const [buildings, counts, links] = await Promise.all([
    findBuildings({ db }),
    countDeviceStates({ db }),
    findInterBuildingLinks({ db }),
  ]);
  const traffic = await readLatestLinkTraffic({ db, linkIds: links.map((row) => row.id) });

  const summaries = new Map(buildings.map((row) => [row.id, { ...row, switches: emptyCounts(), aps: emptyCounts() }]));
  for (const row of counts) {
    if (row.buildingId === null) continue;
    const summary = summaries.get(row.buildingId);
    if (!summary) continue;
    const group = row.kind === "ap" ? summary.aps : summary.switches;
    group[(row.state ?? "unknown") as DeviceState] += row.count;
  }

  return {
    buildings: [...summaries.values()],
    // Both ends are in a building: the query compares them, and a missing building never differs.
    links: links
      .flatMap(({ aBuildingId, bBuildingId, ...row }) =>
        aBuildingId === null || bBuildingId === null ? [] : [{ ...row, aBuildingId, bBuildingId }],
      )
      .map((row) => ({
        id: row.id,
        a: {
          deviceId: row.aDeviceId,
          deviceName: row.aName,
          buildingId: row.aBuildingId,
          port: row.aPort,
          state: (row.aState ?? "unknown") as DeviceState,
        },
        b: {
          deviceId: row.bDeviceId,
          deviceName: row.bName,
          buildingId: row.bBuildingId,
          port: row.bPort,
          state: (row.bState ?? "unknown") as DeviceState,
        },
        traffic: traffic.get(row.id) ?? null,
      })),
  };
}

/*===== Snapshot =====*/
type SnapshotResult = { kind: "success"; snapshot: MapSnapshot } | { kind: "not-found" };

/**
 * One building's map in one call (PLAN.md 3.7): its floors, its devices with their states, the links that touch them
 * with their traffic now, and the other buildings' devices at the far end of those links.
 */
export async function readMapSnapshot({
  db,
  buildingId,
}: {
  db: Database;
  buildingId: number;
}): Promise<SnapshotResult> {
  const buildings = await findBuildings({ db });
  const current = buildings.find((row) => row.id === buildingId);
  if (!current) return { kind: "not-found" };

  const [areas, devices] = await Promise.all([findAreas({ db, buildingId }), findBuildingDevices({ db, buildingId })]);
  const ids = new Set(devices.map((row) => row.id));
  const links = ids.size > 0 ? await findLinksOf({ db, deviceIds: [...ids] }) : [];

  const foreignIds = [
    ...new Set(links.flatMap((row) => [row.aDeviceId, row.bDeviceId]).filter((id) => id !== null && !ids.has(id))),
  ] as number[];
  const linkIds = links.map((row) => row.id);
  const [foreign, traffic, ports, activity] = await Promise.all([
    foreignIds.length > 0 ? findDevicesByIds({ db, ids: foreignIds }) : [],
    readLatestLinkTraffic({ db, linkIds }),
    findLinkPorts({ db, linkIds }),
    findRecentActivity({ db, deviceIds: [...ids], since: new Date(Date.now() - ACTIVITY_WINDOW_MS) }),
  ]);

  const portsOf = new Map<number, LinkPortReading[]>();
  for (const { linkId, ...reading } of ports) portsOf.set(linkId, [...(portsOf.get(linkId) ?? []), reading]);

  return {
    kind: "success",
    snapshot: {
      building: current,
      buildings,
      areas: areas.map(toMapArea),
      devices: [...devices, ...foreign].map((row) => toMapDevice(row, activity.get(row.id))),
      links: links.map((row) =>
        toMapLink({ ...row, traffic: traffic.get(row.id) ?? null, ...linkState(portsOf.get(row.id) ?? []) }),
      ),
    },
  };
}

/** Every building's snapshot, in the campus order (the wall screen, `tv.view`). */
export async function readAllMapSnapshots({ db }: { db: Database }): Promise<MapSnapshot[]> {
  const buildings = await findBuildings({ db });
  const results = await Promise.all(buildings.map((building) => readMapSnapshot({ db, buildingId: building.id })));
  // A building deleted between the two reads is left out.
  return results.flatMap((result) => (result.kind === "success" ? [result.snapshot] : []));
}

/*===== Save Positions =====*/
/**
 * Stores where an admin arranged a building's floors and devices: each device's floor, column and position, and the
 * devices taken off the map. Rows of other buildings in the input are skipped, and so is a device row naming another
 * building's floor, so a crafted request can't move another building's map through this one's id.
 */
export async function saveMapPositions({
  db,
  input,
}: {
  db: Database;
  input: SavePositionsInput;
}): Promise<{ kind: "success" } | { kind: "not-found" }> {
  const buildings = await findBuildings({ db });
  if (!buildings.some((row) => row.id === input.buildingId)) return { kind: "not-found" };
  const areaIds = new Set((await findAreas({ db, buildingId: input.buildingId })).map((row) => row.id));

  await db.transaction(async (tx) => {
    for (const box of input.areas) await updateAreaBox({ db: tx, buildingId: input.buildingId, box });
    for (const position of input.devices) {
      if (position.areaId !== null && !areaIds.has(position.areaId)) continue;
      await updateDevicePosition({ db: tx, buildingId: input.buildingId, position });
    }
    await clearDevicePositions({ db: tx, buildingId: input.buildingId, ids: input.unplaced });
  });
  return { kind: "success" };
}
