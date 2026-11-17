import { utilisation, utilisationLevel } from "#/lib/traffic";
import type { DeviceState } from "#/lib/network-constants";
import type { MapDevice, MapLink, MapSnapshot } from "#/orpc/map/contract";

/*===== Status Wall Model =====*/
// What the status wall draws, read from the buildings' map snapshots: one cell per device, plus one per link in
// trouble, problems first. Pure, so the page and the wall screen get the same cells in the same order.

/** A cell's problem, worst first: the order the wall lists them in. */
export const PROBLEMS = ["down", "unreachable", "degraded", "link-down", "link-full", "logins", "unknown"] as const;

export type Problem = (typeof PROBLEMS)[number];

export type DeviceCell = {
  kind: "device";
  key: string;
  device: MapDevice;
  /** Null for a device that is up with no failed logins. */
  problem: Exclude<Problem, "link-down" | "link-full"> | null;
  building: string;
  /** Its floor or outside area; null when it has none. */
  area: string | null;
  /** The device it hangs from, to say why an unreachable one can't be reached. */
  parent: MapDevice | null;
};

export type LinkCell = {
  kind: "link";
  key: string;
  link: MapLink;
  problem: "link-down" | "link-full";
  building: string;
  /** `s_413 ↔ s_412` */
  name: string;
  /** `Gi1/0/48 ↔ Gi1/0/1`; null when neither end has a port. */
  ports: string | null;
  /** The busier direction, for a full link. */
  bps: number;
  share: number;
};

export type WallCell = DeviceCell | LinkCell;

export type Wall = {
  cells: WallCell[];
  /** Every building's own devices. */
  total: number;
  up: number;
  /** How many cells have each problem; problems with none are left out. */
  counts: { problem: Problem; count: number }[];
};

const DEVICE_PROBLEM: Record<DeviceState, DeviceCell["problem"]> = {
  up: null,
  down: "down",
  unreachable: "unreachable",
  degraded: "degraded",
  unknown: "unknown",
};

/**
 * The wall for these buildings. Within a problem, and among the healthy, cells go by name rather than by time, so a
 * cell keeps its place on the screen from one refresh to the next. A link between two buildings is in both
 * snapshots and counts once.
 */
export function buildWall(snapshots: MapSnapshot[]): Wall {
  const devices: DeviceCell[] = [];
  const links = new Map<number, LinkCell>();

  for (const snapshot of snapshots) {
    const byId = new Map(snapshot.devices.map((device) => [device.id, device]));
    const areas = new Map(snapshot.areas.map((area) => [area.id, area.name]));
    const building = snapshot.building.name;

    /*------ Devices ------*/
    for (const device of snapshot.devices) {
      if (device.buildingId !== snapshot.building.id) continue;
      const state = DEVICE_PROBLEM[device.state];
      devices.push({
        kind: "device",
        key: `d${device.id}`,
        device,
        problem: state ?? (device.activity.failedLogins > 0 ? "logins" : null),
        building,
        area: device.areaId === null ? null : (areas.get(device.areaId) ?? null),
        parent: device.parentDeviceId === null ? null : (byId.get(device.parentDeviceId) ?? null),
      });
    }

    /*------ Links ------*/
    for (const link of snapshot.links) {
      if (links.has(link.id)) continue;
      const bps = link.traffic ? Math.max(link.traffic.downBps, link.traffic.upBps) : 0;
      const share = (link.traffic && utilisation({ bps, speedMbps: link.traffic.speedMbps })) ?? 0;
      // "Full" is the map's top traffic colour (`map_legend_high`), so the wall and the diagram agree.
      const problem = link.state === "down" ? "link-down" : utilisationLevel(share) === "high" ? "link-full" : null;
      if (!problem) continue;
      const a = byId.get(link.aDeviceId)?.name ?? "?";
      const b = (link.bDeviceId === null ? link.bLabel : byId.get(link.bDeviceId)?.name) ?? "?";
      links.set(link.id, {
        kind: "link",
        key: `l${link.id}`,
        link,
        problem,
        building,
        name: `${a} ↔ ${b}`,
        ports: link.aPort || link.bPort ? `${link.aPort || "—"} ↔ ${link.bPort ?? "—"}` : null,
        bps,
        share,
      });
    }
  }

  /*------ Order ------*/
  const rank = (cell: WallCell) => (cell.problem === null ? PROBLEMS.length : PROBLEMS.indexOf(cell.problem));
  const cells = [...devices, ...links.values()].toSorted(
    (a, b) => rank(a) - rank(b) || cellName(a).localeCompare(cellName(b), "en", { numeric: true }),
  );

  return {
    cells,
    total: devices.length,
    up: devices.filter((cell) => cell.device.state === "up").length,
    counts: PROBLEMS.map((problem) => ({
      problem,
      count: cells.filter((cell) => cell.problem === problem).length,
    })).filter(({ count }) => count > 0),
  };
}

const cellName = (cell: WallCell) => (cell.kind === "device" ? cell.device.name : cell.name);

/** Problems that light the cell up, twice the size: everything but a device not checked yet. */
export const isAlert = (problem: Problem | null): problem is Exclude<Problem, "unknown"> =>
  problem !== null && problem !== "unknown";

/** Problems that mean something is broken, not only worth a look: what sounds the wall screen's alarm. */
const BROKEN: Problem[] = ["down", "unreachable", "degraded", "link-down"];

/** Whether any device or link on the wall is broken: the wall screen blinks red while one is. */
export const isBroken = (wall: Wall) => wall.counts.some(({ problem }) => BROKEN.includes(problem));
