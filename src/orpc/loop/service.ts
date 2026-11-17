import { FOLD_MAX_MS } from "#/collector/syslog-folds";
import type { Database } from "#/db/client.server";
import { readPortConfig } from "#/orpc/jack/port-config";
import { findDescriptions, findJacks, findLastSyslog, findLatestConfigs } from "#/orpc/jack/repository";
import { LOOP_EVENT_LIMIT } from "#/orpc/loop/contract";
import type { LoopList, LoopPort, LoopSwitchProblem, LoopWindowDays } from "#/orpc/loop/contract";
import { groupFlaps } from "#/orpc/loop/group";
import { findEventsOfType, findLinkEnds, findLoopSwitches } from "#/orpc/loop/repository";

/*===== Loops and MAC Flaps =====*/

const DAY_MS = 86_400_000;

const portKey = (deviceId: number, port: string) => `${deviceId}:${port}`;

/**
 * The window's flaps grouped per switch and port pair (`groupFlaps`), each port with what is known about it (its
 * description, wall jack, map link, trunk) and the switches whose lines may not
 * reach the monitor.
 */
export async function listLoops({
  db,
  days,
  now = new Date(),
}: {
  db: Database;
  days: LoopWindowDays;
  now?: Date;
}): Promise<LoopList> {
  const since = new Date(now.getTime() - days * DAY_MS);
  // An episode that ends inside the window may have started up to `FOLD_MAX_MS` before it.
  const [flapRows, switches] = await Promise.all([
    findEventsOfType({ db, type: "mac_flap", from: new Date(since.getTime() - FOLD_MAX_MS), limit: LOOP_EVENT_LIMIT }),
    findLoopSwitches(db),
  ]);
  const groups = groupFlaps({ events: flapRows, since });
  const switchIds = switches.map((row) => row.id);
  const flapIds = [...new Set(groups.map((group) => group.deviceId))];

  const [lastSyslog, configs, descriptions, jacks, linkEnds] = await Promise.all([
    findLastSyslog({ db, deviceIds: switchIds }),
    findLatestConfigs({ db, deviceIds: flapIds }),
    findDescriptions({ db, deviceIds: flapIds }),
    findJacks({ db, deviceIds: flapIds }),
    findLinkEnds({ db, deviceIds: flapIds }),
  ]);

  /*------ Ports ------*/
  const descriptionOf = new Map(descriptions.map((row) => [portKey(row.deviceId, row.port), row.description]));
  const jackOf = new Map(jacks.map((row) => [portKey(row.deviceId, row.port), row.label]));
  const linkOf = new Map(linkEnds.map((row) => [portKey(row.deviceId, row.port), row.to]));
  const trunks = new Map(configs.map((row) => [row.deviceId, new Set(readPortConfig(row.content).trunkPorts)]));
  const portOf = (deviceId: number, name: string): LoopPort => {
    const key = portKey(deviceId, name);
    return {
      name,
      description: descriptionOf.get(key) ?? null,
      jack: jackOf.get(key) ?? null,
      linkTo: linkOf.get(key) ?? null,
      trunk: trunks.get(deviceId)?.has(name) ?? false,
    };
  };

  /*------ Switches ------*/
  const byId = new Map(switches.map((row) => [row.id, row]));
  const placeOf = (deviceId: number) => {
    const row = byId.get(deviceId);
    const parts = [row?.buildingName, row?.areaName].filter((part): part is string => Boolean(part));
    return parts.length > 0 ? parts.join(" · ") : null;
  };
  const troubled = switches.flatMap((row) => {
    const problems: LoopSwitchProblem[] = [];
    if (row.setupMissing?.includes("logging")) problems.push("no_logging");
    else if (row.setupStage !== null) problems.push("not_set_up");
    if (row.state === "down" || row.state === "unreachable") problems.push("down");
    if (!lastSyslog.some((entry) => entry.deviceId === row.id)) problems.push("never_logged");
    return problems.length > 0 ? [{ id: row.id, name: row.name, problems }] : [];
  });

  return {
    now,
    days,
    switchCount: switches.length,
    groups: groups.map((group) => ({
      ...group,
      deviceName: byId.get(group.deviceId)?.name ?? `#${group.deviceId}`,
      place: placeOf(group.deviceId),
      ports: [portOf(group.deviceId, group.ports[0]), portOf(group.deviceId, group.ports[1])],
    })),
    troubled,
  };
}
