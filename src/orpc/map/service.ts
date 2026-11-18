import type { Database } from "#/db/client.server";
import type { DeviceState } from "#/lib/network-constants";
import { createLogger } from "#/lib/logger.server";
import type { AddLinkInput, Campus, MapSnapshot, SavePositionsInput, StateCounts } from "#/orpc/map/contract";
import { linkState } from "#/orpc/map/link-state";
import type { LinkPortReading } from "#/orpc/map/link-state";
import { toMapArea, toMapDevice, toMapLink } from "#/orpc/map/mapper";
import {
  clearDevicePositions,
  countDeviceStates,
  deleteDrawnLink,
  findAreas,
  findBuildingDevices,
  findBuildings,
  findDevicesByIds,
  findInterBuildingLinks,
  findLinkEnds,
  findLinkPorts,
  findLinksOf,
  findRecentActivity,
  portExists,
  replaceDrawnLink,
  updateAreaBox,
  updateDevicePosition,
} from "#/orpc/map/repository";
import { applyNetworkTree } from "#/orpc/topology/service";
import { readLatestLinkTraffic } from "#/orpc/traffic/service";
import { m } from "#/paraglide/messages";

const log = createLogger("map");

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

  const summaries = new Map(
    buildings.map((row) => [row.id, { ...row, switches: emptyCounts(), others: emptyCounts() }]),
  );
  for (const row of counts) {
    if (row.buildingId === null) continue;
    const summary = summaries.get(row.buildingId);
    if (!summary) continue;
    const group = row.kind === "other" ? summary.others : summary.switches;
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

/*===== Drawn Links =====*/
/** Runs the network tree after a drawn link changed: the device behind it hangs from its new far end. */
async function runNetworkTree(db: Database): Promise<void> {
  const moved = await applyNetworkTree({ db });
  if (moved.length > 0) log.info({ changes: moved }, "upstream devices set from the network tree");
}

/**
 * Links an other device to a switch, or to a hub (an other device with the `network` icon), in place of the link it had
 * up (`map.addLink`).
 *
 * @returns `invalid` with per-field messages: not an other device, a far end that can't take it, an unknown port.
 */
export async function addDrawnLink({
  db,
  input,
}: {
  db: Database;
  input: AddLinkInput;
}): Promise<{ kind: "added"; linkId: number } | { kind: "invalid"; fields: Record<string, string> }> {
  const ends = await findLinkEnds({ db, ids: [input.deviceId, input.toDeviceId] });
  const from = ends.find((row) => row.id === input.deviceId);
  const to = input.toDeviceId === input.deviceId ? undefined : ends.find((row) => row.id === input.toDeviceId);
  const isSwitch = to?.kind === "switch" || to?.kind === "core";
  const isHub = to?.kind === "other" && to.icon === "network";

  if (from?.kind !== "other") return { kind: "invalid", fields: { deviceId: m.map_link_error_from() } };
  if (!isSwitch && !isHub) return { kind: "invalid", fields: { toDeviceId: m.map_link_error_to() } };
  // A hub has no ports the monitor knows; a switch's must be one its SNMP walk found.
  if (input.port !== null && (!isSwitch || !(await portExists({ db, deviceId: input.toDeviceId, port: input.port }))))
    return { kind: "invalid", fields: { port: m.map_link_error_port() } };

  const linkId = await replaceDrawnLink({ db, ...input });
  log.info({ linkId, ...input }, "link drawn");
  await runNetworkTree(db);
  return { kind: "added", linkId };
}

/** Removes a link with an other device at one end (`map.removeLink`); false when there is no such link. */
export async function removeDrawnLink({ db, linkId }: { db: Database; linkId: number }): Promise<boolean> {
  const removed = await deleteDrawnLink({ db, linkId });
  if (!removed) return false;
  log.info({ linkId }, "drawn link removed");
  await runNetworkTree(db);
  return true;
}
