import type { Database } from "#/db/client.server";
import type { DeviceState, LinkKind } from "#/lib/network-constants";
import { DEVICE_STATES } from "#/lib/network-constants";
import { findLinkPorts } from "#/orpc/hub/repository";
import { readPortConfig } from "#/orpc/jack/port-config";
import type { PortConfig } from "#/orpc/jack/port-config";
import { findLatestConfigs } from "#/orpc/jack/repository";
import { ERROR_WINDOWS } from "#/orpc/ports/contract";
import type { ErrorList, ErrorPort, ErrorWindow, UnusedList, UnusedPort, UnusedSwitch } from "#/orpc/ports/contract";
import { likelyCauses, rankErrorPorts } from "#/orpc/ports/error-causes";
import {
  findErrorTotals,
  findInterfaces,
  findJacks,
  findPorts,
  findSwitches,
  findTrafficBytes,
} from "#/orpc/ports/repository";
import { comparePorts, judgePort } from "#/orpc/ports/unused";

/*===== Port Tools =====*/

const HOUR_MS = 3_600_000;

const portKey = (deviceId: number, port: string) => `${deviceId}:${port}`;

/** What every port lookup needs about these switches: their archived port settings, map links and wall jacks. */
async function portContext({ db, deviceIds }: { db: Database; deviceIds: number[] }) {
  const [configs, links, jacks] = await Promise.all([
    findLatestConfigs({ db, deviceIds }),
    findLinkPorts({ db, deviceIds }),
    findJacks({ db, deviceIds }),
  ]);
  const settings = new Map<number, PortConfig>(configs.map((entry) => [entry.deviceId, readPortConfig(entry.content)]));
  const linkKinds = new Map<string, LinkKind>(
    links.map((entry) => [portKey(entry.deviceId, entry.port), entry.kind as LinkKind]),
  );
  const jackOf = new Map(jacks.map((entry) => [portKey(entry.deviceId, entry.port), entry.label]));
  return { settings, linkKinds, jackOf };
}

const asState = (state: string | null): DeviceState =>
  DEVICE_STATES.includes(state as DeviceState) ? (state as DeviceState) : "unknown";

/*===== Unused Ports =====*/

/**
 * Every switch with its access ports sorted into unused, not known yet (never up on a switch watched for less than a
 * month) and shut down, by building, floor and name (`judgePort`).
 */
export async function listUnusedPorts({ db, now = new Date() }: { db: Database; now?: Date }): Promise<UnusedList> {
  const switches = await findSwitches({ db });
  const deviceIds = switches.map((entry) => entry.id);
  const [ports, context] = await Promise.all([findPorts({ db, deviceIds }), portContext({ db, deviceIds })]);

  // After a reload a port's name can sit on two ifIndexes; the one discovery saw last is the port now.
  const latest = new Map<string, (typeof ports)[number]>();
  for (const row of ports) {
    const key = portKey(row.deviceId, row.port);
    const seen = latest.get(key);
    if (!seen || seen.lastSeenAt < row.lastSeenAt) latest.set(key, row);
  }
  const byDevice = new Map<number, (typeof ports)[number][]>();
  for (const row of latest.values()) byDevice.set(row.deviceId, [...(byDevice.get(row.deviceId) ?? []), row]);

  return {
    now,
    switches: switches.map((entry): UnusedSwitch => {
      const config = context.settings.get(entry.id) ?? null;
      const skipped = new Set(
        [...context.linkKinds.keys()]
          .filter((key) => key.startsWith(`${entry.id}:`))
          .map((key) => key.slice(`${entry.id}:`.length)),
      );
      const result: Pick<UnusedSwitch, "unused" | "waiting" | "shutdown"> = { unused: [], waiting: [], shutdown: [] };
      let accessPorts = 0;
      const rows = (byDevice.get(entry.id) ?? []).toSorted((a, b) => comparePorts(a.port, b.port));
      for (const row of rows) {
        const verdict = judgePort({ entry: row, config, skipped, watchedSince: entry.createdAt, now });
        if (verdict === "skipped") continue;
        const port: UnusedPort = {
          port: row.port,
          lastUpAt: row.lastUpAt,
          description: row.description || config?.descriptions[row.port] || null,
          jack: context.jackOf.get(portKey(entry.id, row.port)) ?? null,
          accessVlan: config?.vlans[row.port] ?? null,
        };
        if (verdict === "shutdown") {
          result.shutdown.push(port);
          continue;
        }
        accessPorts += 1;
        if (verdict === "unused") result.unused.push(port);
        if (verdict === "too-soon") result.waiting.push(port);
      }
      return {
        id: entry.id,
        name: entry.name,
        buildingId: entry.buildingId,
        buildingName: entry.buildingName,
        areaName: entry.areaName,
        state: asState(entry.state),
        watchedSince: entry.createdAt,
        polled: rows.length > 0,
        accessPorts,
        // Longest unused first, never-up ones (the longest of all) on top; the port order within each.
        unused: result.unused.toSorted((a, b) => (a.lastUpAt?.getTime() ?? 0) - (b.lastUpAt?.getTime() ?? 0)),
        waiting: result.waiting,
        shutdown: result.shutdown,
      };
    }),
  };
}

/*===== Error Ports =====*/

/**
 * Ports that counted errors within the window, most first, with their traffic, place, map link and likely causes.
 * Port-channels and VLAN interfaces are left out: a channel's errors are its members', each listed on its own.
 */
export async function listErrorPorts({
  db,
  window,
  now = new Date(),
}: {
  db: Database;
  window: ErrorWindow;
  now?: Date;
}): Promise<ErrorList> {
  const since = new Date(now.getTime() - ERROR_WINDOWS[window] * HOUR_MS);
  const [switches, totals] = await Promise.all([
    findSwitches({ db }),
    findErrorTotals({ db, since, hourAgo: new Date(now.getTime() - HOUR_MS) }),
  ]);
  const interfaceIds = totals.map((row) => row.interfaceId);
  const [interfaces, bytes] = await Promise.all([
    findInterfaces({ db, interfaceIds }),
    findTrafficBytes({ db, interfaceIds, since }),
  ]);
  const portOf = new Map(
    interfaces.filter((row) => /^(Fa|Gi|Te|Tw|Fi|Hu|Et)\d/.test(row.port)).map((row) => [row.id, row]),
  );
  const context = await portContext({ db, deviceIds: [...new Set(interfaces.map((row) => row.deviceId))] });

  const ports = totals.flatMap((row): ErrorPort[] => {
    const port = portOf.get(row.interfaceId);
    if (!port) return [];
    const key = portKey(port.deviceId, port.port);
    const config = context.settings.get(port.deviceId);
    const link = context.linkKinds.get(key) ?? null;
    const duplex = config?.duplex[port.port] ?? null;
    return [
      {
        deviceId: port.deviceId,
        deviceName: port.deviceName,
        port: port.port,
        inErrors: row.inErrors,
        outErrors: row.outErrors,
        lastHourErrors: row.lastHourErrors,
        pollsWithErrors: row.polls,
        firstAt: row.firstAt,
        lastAt: row.lastAt,
        bytes: bytes.get(row.interfaceId) ?? 0,
        description: port.description || config?.descriptions[port.port] || null,
        jack: context.jackOf.get(key) ?? null,
        link,
        duplex,
        operStatus: port.operStatus,
        causes: likelyCauses({ inErrors: row.inErrors, outErrors: row.outErrors, duplex, link }),
      },
    ];
  });

  return {
    now,
    window,
    switches: switches.map((entry) => ({
      id: entry.id,
      name: entry.name,
      buildingId: entry.buildingId,
      buildingName: entry.buildingName,
      areaName: entry.areaName,
    })),
    ports: rankErrorPorts(ports),
  };
}
