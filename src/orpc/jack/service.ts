import type { Database } from "#/db/client.server";
import { DEVICE_STATES } from "#/lib/network-constants";
import type { DeviceState } from "#/lib/network-constants";
import { JACK_HUNT_MAX_MS, JACK_WATCH_LIMIT } from "#/orpc/jack/contract";
import type {
  JackPlaces,
  JackPortEvent,
  JackScope,
  JackScopeInput,
  JackSwitch,
  JackSwitchProblem,
} from "#/orpc/jack/contract";
import { readPortConfig } from "#/orpc/jack/port-config";
import {
  deleteJack,
  findArea,
  findAreas,
  findBuilding,
  findBuildings,
  findDescriptions,
  findJackDevice,
  findJacks,
  findLastSyslog,
  findLatestConfigs,
  findPlacedSwitches,
  findPortEvents,
  findScopeSwitchIds,
  findScopeSwitches,
  upsertJack,
} from "#/orpc/jack/repository";

/*===== Places =====*/

/** Every building with its floors and how many switches each holds. */
export async function listPlaces(db: Database): Promise<JackPlaces> {
  const [buildings, areas, placed] = await Promise.all([findBuildings(db), findAreas(db), findPlacedSwitches(db)]);
  const count = (match: (row: (typeof placed)[number]) => boolean) => placed.filter(match).length;
  return {
    buildings: buildings.map((entry) => ({
      id: entry.id,
      name: entry.name,
      switches: count((row) => row.buildingId === entry.id),
      areas: areas
        .filter((row) => row.buildingId === entry.id)
        .map((row) => ({ id: row.id, name: row.name, switches: count((placedRow) => placedRow.areaId === row.id) })),
    })),
  };
}

/*===== Scope =====*/

export type ScopeResult = { kind: "ok"; scope: JackScope } | { kind: "not-found" };

const asState = (value: string | null): DeviceState =>
  DEVICE_STATES.includes(value as DeviceState) ? (value as DeviceState) : "unknown";

/**
 * The switches a hunt watches, each with what may keep its port changes from reaching the monitor: its set-up missing
 * the `logging` section (or not finished), the switch down, or ports configured not to log link changes.
 */
export async function readScope({ db, buildingId, areaId }: { db: Database } & JackScopeInput): Promise<ScopeResult> {
  const building = await findBuilding({ db, buildingId });
  if (!building) return { kind: "not-found" };
  const area = areaId === undefined ? null : await findArea({ db, buildingId, areaId });
  if (areaId !== undefined && !area) return { kind: "not-found" };

  const rows = await findScopeSwitches({ db, buildingId, areaId });
  const deviceIds = rows.map((row) => row.id);
  const [lastSyslog, configs, descriptions, jacks] = await Promise.all([
    findLastSyslog({ db, deviceIds }),
    findLatestConfigs({ db, deviceIds }),
    findDescriptions({ db, deviceIds }),
    findJacks({ db, deviceIds }),
  ]);

  const switches = rows.map((row): JackSwitch => {
    const config = configs.find((entry) => entry.deviceId === row.id);
    const ports = config
      ? readPortConfig(config.content)
      : { silentPorts: [], trunkPorts: [], vlans: {}, voiceVlans: {} };
    const state = asState(row.state);
    const problems: JackSwitchProblem[] = [];
    if (row.setupMissing?.includes("logging")) problems.push("no_logging");
    else if (row.setupStage !== null) problems.push("not_set_up");
    if (state === "down" || state === "unreachable") problems.push("down");
    if (ports.silentPorts.length > 0) problems.push("silent_ports");
    return {
      id: row.id,
      name: row.name,
      areaName: row.areaName,
      state,
      lastSyslogAt: lastSyslog.find((entry) => entry.deviceId === row.id)?.at ?? null,
      problems,
      silentPorts: ports.silentPorts,
      trunkPorts: ports.trunkPorts,
      vlans: ports.vlans,
      descriptions: Object.fromEntries(
        descriptions.filter((entry) => entry.deviceId === row.id).map((entry) => [entry.port, entry.description]),
      ),
      jacks: Object.fromEntries(
        jacks.filter((entry) => entry.deviceId === row.id).map((entry) => [entry.port, entry.label]),
      ),
    };
  });

  return { kind: "ok", scope: { building, area, switches } };
}

/*===== Watch =====*/

/**
 * The scope's port changes since `since`, newest first. A start older than `JACK_HUNT_MAX_MS` has ended and reads
 * nothing.
 */
export async function watchPorts({
  db,
  buildingId,
  areaId,
  since,
  now = new Date(),
}: { db: Database; since: Date; now?: Date } & JackScopeInput) {
  if (now.getTime() - since.getTime() > JACK_HUNT_MAX_MS) return { now, ended: true, events: [] };
  const deviceIds = await findScopeSwitchIds({ db, buildingId, areaId });
  const rows = await findPortEvents({ db, deviceIds, since, limit: JACK_WATCH_LIMIT });
  const events = rows.flatMap((row): JackPortEvent[] => {
    const port = row.data.port;
    if (row.deviceId === null || typeof port !== "string") return [];
    return [{ id: row.id, at: row.at, deviceId: row.deviceId, port, state: row.type === "port_up" ? "up" : "down" }];
  });
  return { now, ended: false, events };
}

/*===== Name =====*/

export type NameResult = { kind: "ok"; label: string | null } | { kind: "not-found" };

/** Names the wall jack on a switch port, or removes its name when `label` is empty (already trimmed by the contract). */
export async function nameJack({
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
}): Promise<NameResult> {
  if (!(await findJackDevice({ db, deviceId }))) return { kind: "not-found" };
  if (label === "") {
    await deleteJack({ db, deviceId, port });
    return { kind: "ok", label: null };
  }
  await upsertJack({ db, deviceId, port, label, userId });
  return { kind: "ok", label };
}
