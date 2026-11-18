import type { Edge, Node } from "@xyflow/react";

import { DEVICE_SIDES } from "#/lib/network-constants";
import type { AreaKind, DeviceSide, DeviceState } from "#/lib/network-constants";
import { utilisation, utilisationLevel } from "#/lib/traffic";
import type { MapArea, MapDevice, MapLink, MapSnapshot } from "#/orpc/map/contract";

/*===== Building Map Graph =====*/
// Turns `map.snapshot` into React Flow nodes and edges (PLAN.md 3.7): one group node per floor, a node per device
// inside it, and a small "stub" for each link end that isn't drawn as a node. A link to a core is no line at all: it's
// an uplink cap on its switch's top edge (`UplinkTag`), since every switch has one and the core may be in another
// building. A link to a device nobody has placed isn't drawn until it is. Saved positions are used, put on the grid
// (`MAP_GRID`), so the main building looks like its draw.io diagram; what has a floor but no position (the second
// building, a switch placed from the devices panel's menu) is laid out here: south column on the left, north on the
// right, each chain from the core down, APs beside their switch. A device with neither a floor nor a position isn't
// drawn (`isPlaced`).
//
// The canvas is always left to right (`dir="ltr"`), like the diagram, whatever the page's language.

/*------ Geometry ------*/
/**
 * The canvas's grid: the background's lines, and the step arrange mode snaps to. Areas sit on it and are whole cells, so
 * a floor stacked under another stays on it too; a device the admin put somewhere by hand (outside the floors' columns)
 * sits on it as well.
 */
export const MAP_GRID = 24;
// The draw.io diagram's sizes, so its saved coordinates fit these nodes.
export const SWITCH_SIZE = { width: 264, height: 58 };
export const AP_SIZE = { width: 150, height: 44 };
/** A tag carries a building's or a box's name. */
export const STUB_SIZE = { width: 200, height: 26 };
const FLOOR_WIDTH = 820;
const FLOOR_MIN_HEIGHT = 200;
/** Where an outside area places a device that has no position yet. */
const COLUMN_X: Record<DeviceSide, number> = { south: 29, north: 509 };
/** A floor's columns: the south one from its left edge, the north one from its middle (the diagram's, at 820 wide). */
const SOUTH_X = 29;
const NORTH_X_FROM_MIDDLE = 99;
/** Room above the first switch for the floor's label, and below the last one. */
const FLOOR_TOP = 50;
const FLOOR_BOTTOM = 40;
const ROW = 135;
/** Between two devices stacked in a floor's column. */
const STACK_GAP = ROW - SWITCH_SIZE.height;
/** Between two APs beside the same switch. */
const AP_SPACING = 12;
/** Between an AP and its switch: room for the switch's port tag and the line's turn. */
const AP_GAP = 96;
const STUB_GAP = 46;
/** Room per port tag on a node's side. */
const PORT_SPACING = 22;

/*------ Node Data ------*/
export type Side = "left" | "right";

/** A port drawn on a device's edge, where a link's line starts. */
export type PortHandle = { id: string; label: string; side: Side; offset: number };

export type FloorNodeData = { areaId: number; name: string; kind: AreaKind };

/**
 * How a link looks: how full it is, no traffic known, `down` (purple and dashed: it was up and isn't now), or `unknown`
 * (grey and dashed: never connected, or an end in trouble so nothing says how the link is).
 */
export type LinkLevel = "low" | "medium" | "high" | "idle" | "down" | "unknown";

/** A switch's link to a core, drawn as a cap on the switch's top edge instead of a line. */
export type UplinkTag = {
  link: MapLink;
  /** This switch's port, as the port tags show it (`24`, `23-24`). */
  port: string;
  core: MapDevice;
  corePort: string;
  level: LinkLevel;
  /** `s_413 Gi0/23 – core Gi1/0/19`: the link for screen readers and its tooltip. */
  name: string;
};

export type DeviceNodeData = { device: MapDevice; ports: PortHandle[]; uplinks: UplinkTag[]; dimmed: boolean };

/** A link end that isn't a node here: a device in another building, or a box nobody monitors (`bLabel`). */
export type StubEndData =
  { kind: "building"; device: MapDevice; buildingId: number; buildingName: string } | { kind: "label"; label: string };

export type StubNodeData = StubEndData & {
  /** Its one handle's id, and the side it is on: facing the device or stub at the link's other end. */
  handle: string;
  side: Side;
  dimmed: boolean;
};

export type FloorNode = Node<FloorNodeData, "floor">;
export type DeviceNode = Node<DeviceNodeData, "device">;
export type StubNode = Node<StubNodeData, "stub">;
/** Arrange mode's dashed box where a dragged device will land (`BuildingMapCanvas` adds it, not the graph). */
export type SlotNode = Node<Record<string, never>, "slot">;
export type MapNode = FloorNode | DeviceNode | StubNode | SlotNode;

export type LinkEdgeData = {
  link: MapLink;
  /** `down` and `unknown` lines show no traffic: `down` says since when instead. */
  level: LinkLevel;
  /** `s_413 Gi0/23 – core Gi1/0/19`: the link for screen readers and its tooltip. */
  name: string;
  /**
   * Where the traffic label goes when not at the line's middle: a link to a tag (another building beside its switch)
   * is too short for one, so the label sits just above the tag, `dx`/`dy` from that end's handle.
   */
  labelAt?: { end: "source" | "target"; dx: number; dy: number };
};
export type TrafficEdge = Edge<LinkEdgeData, "traffic">;
export type MapEdge = TrafficEdge;

export type MapFilters = {
  /** Draw access points and their links. */
  aps: boolean;
  /** Fade everything that is up, so problems stand out. */
  problems: boolean;
};

/*===== Helpers =====*/
type Point = { x: number; y: number };

/**
 * A line's width by its busier direction, on a log scale: 1.5 px at 1 Mb/s or less, 6 px at 10 Gb/s, so a 100 Mb/s
 * link and a 900 Mb/s one still look different.
 */
function strokeWidth(bps: number): number {
  const decades = Math.log10(Math.max(bps, 1e6) / 1e6);
  return 1.5 + 4.5 * Math.min(1, decades / 4);
}

/**
 * A link's look. Its own ports come first: a link that went down is `down` whatever its switches' states (a switch
 * that lost power takes its link down with it). Otherwise an end in trouble, or a port never connected, leaves it
 * `unknown`; else how full it is.
 */
function linkLevel(link: MapLink, endInTrouble: boolean): LinkLevel {
  if (link.state === "down") return "down";
  if (endInTrouble || link.state === "not-connected") return "unknown";
  const share =
    link.traffic &&
    utilisation({ bps: Math.max(link.traffic.downBps, link.traffic.upBps), speedMbps: link.traffic.speedMbps });
  return share == null ? "idle" : utilisationLevel(share);
}

/** Whether a line at `level` shows its traffic: not when it's down or nothing says how it is. */
export const hasTraffic = (level: LinkLevel) => level !== "down" && level !== "unknown";

type Box = Point & { width: number; height: number };

/** The nearest point on the grid. */
export const snapToMapGrid = ({ x, y }: Point): Point => ({
  x: Math.round(x / MAP_GRID) * MAP_GRID,
  y: Math.round(y / MAP_GRID) * MAP_GRID,
});
/** A length grown to whole grid cells. */
const wholeCells = (length: number) => Math.ceil(length / MAP_GRID) * MAP_GRID;

export const deviceNodeId = (id: number) => `device-${id}`;
const floorNodeId = (id: number) => `area-${id}`;

/** Widths device boxes need to show their name and address whole, by device id (`DeviceNode` measures them). */
export type DeviceWidths = ReadonlyMap<number, number>;

/** A device's box: the diagram's size, wider when its name or address needs more room. */
export function deviceSize(
  device: Pick<MapDevice, "id" | "kind">,
  widths?: DeviceWidths,
): { width: number; height: number } {
  const size = device.kind === "ap" ? AP_SIZE : SWITCH_SIZE;
  return { ...size, width: Math.max(size.width, widths?.get(device.id) ?? 0) };
}

/** `Gi0/23` → `23`, `Gi1/0/19` → `19`; a port-channel by its members (`23-24`), as the diagram labels them. */
export function portLabel(port: string | null, members?: string[]): string {
  if (port === null) return "?";
  if (members && members.length > 0) {
    const labels = members.map((member) => portLabel(member));
    // Stack members' 10G ports all end in 1 (`Te1/1/1`, `Te2/1/1`): the channel's own name says more.
    if (new Set(labels).size === labels.length) return labels.join("-");
  }
  const physical = /^[A-Za-z]+[\d/]*\/(\d+)$/.exec(port);
  return physical ? physical[1] : port;
}

const isProblem = (state: DeviceState) => state === "down" || state === "unreachable" || state === "degraded";

/** How many hops each device is from a device without a parent; loops count as roots. */
function depths(devices: MapDevice[]): Map<number, number> {
  const byId = new Map(devices.map((device) => [device.id, device]));
  const result = new Map<number, number>();
  for (const device of devices) {
    const seen = new Set<number>();
    let current: MapDevice | undefined = device;
    while (current?.parentDeviceId != null && !seen.has(current.id)) {
      seen.add(current.id);
      current = byId.get(current.parentDeviceId);
    }
    result.set(device.id, seen.size);
  }
  return result;
}

/**
 * A core with no position isn't drawn: its links are caps on each switch (`UplinkTag`). One placed on the map is a box,
 * still without lines.
 */
export const isStubCore = (device: MapDevice) => device.kind === "core" && device.position === null;

/** Whether an other device's drawn link may end at it: a switch, a core, or a hub (an other device with that icon). */
export const canTakeLink = (device: Pick<MapDevice, "kind" | "icon">) =>
  device.kind === "switch" || device.kind === "core" || (device.kind === "other" && device.icon === "network");

/**
 * Whether the device has a place on the map: a floor (laid out there when it has no position yet), or a position on
 * the canvas. One with neither waits in arrange mode's devices panel for an admin to drag it somewhere.
 */
export const isPlaced = (device: MapDevice) => device.areaId !== null || device.position !== null;

/** Stubs sit on the outer side: the building's edge. */
const outerSide = (device: MapDevice): Side => (device.side === "south" ? "left" : "right");

/*===== Layout =====*/
type Layout = {
  /** Each drawn area's box, saved or laid out. */
  boxes: Map<number, Box>;
  /** Each drawn device's position: relative to its area's box, or to the canvas without one (always saved). */
  positions: Map<number, Point>;
};

/**
 * Lays out the building: a floor's devices are stacked in its columns (`stackFloor`), an outside area keeps the saved
 * positions and places only what has none (`placeFree`), and areas without a box go below the saved ones, highest floor
 * first. Then the areas are settled so none overlaps the one above it (`settleBoxes`).
 */
function layOut({
  areas,
  devices,
  widths,
  linkCounts,
}: {
  areas: MapArea[];
  devices: MapDevice[];
  widths: DeviceWidths;
  linkCounts: ReadonlyMap<number, number>;
}): Layout {
  const positions = new Map<number, Point>();
  const depth = depths(devices);
  const byId = new Map(devices.map((device) => [device.id, device]));
  // Positions saved before the grid snap onto it, except on a floor, where a saved position is only a place in line
  // (`stackFloor`) and snapping could swap two close ones.
  const floorIds = new Set(areas.filter((area) => area.kind === "floor").map((area) => area.id));
  for (const device of devices) {
    if (!device.position) continue;
    const inLine = device.areaId !== null && floorIds.has(device.areaId);
    positions.set(device.id, inLine ? device.position : snapToMapGrid(device.position));
  }

  /*------ Within Each Area ------*/
  const sizes = new Map<number, { width: number; height: number }>();
  for (const area of areas) {
    const members = devices.filter((device) => device.areaId === area.id);
    // An AP drawn beside its switch, when they share the area, takes no place of its own.
    const parentOf = (device: MapDevice) =>
      device.kind === "ap" && device.parentDeviceId !== null && byId.get(device.parentDeviceId)?.areaId === area.id
        ? byId.get(device.parentDeviceId)
        : undefined;
    const context = { members, positions, widths, depth, parentOf };
    sizes.set(
      area.id,
      area.kind === "floor"
        ? stackFloor({ ...context, width: area.box?.width ?? FLOOR_WIDTH, linkCounts })
        : placeFree(context),
    );
  }

  /*------ Area Boxes ------*/
  // On the grid and whole cells, even when saved before it: the floors stack edge to edge, so one off it would put
  // every floor below it off too.
  const saved = new Map<number, Box>();
  for (const area of areas) {
    if (!area.box) continue;
    const { width, height } = area.box;
    saved.set(area.id, { ...snapToMapGrid(area.box), width: wholeCells(width), height: wholeCells(height) });
  }
  const savedList = [...saved.values()];
  const left = savedList.length > 0 ? Math.min(...savedList.map((box) => box.x)) : 0;
  let top = savedList.length > 0 ? Math.max(...savedList.map((box) => box.y + box.height)) : 0;
  // Floors from the top down, then the outside areas.
  const unboxed = areas
    .filter((area) => !area.box)
    .toSorted((a, b) => Number(a.kind === "outside") - Number(b.kind === "outside") || b.sort - a.sort);
  for (const area of unboxed) {
    const { width, height } = sizes.get(area.id)!;
    saved.set(area.id, { x: left, y: top, width: wholeCells(width), height: wholeCells(height) });
    top += wholeCells(height);
  }
  // A floor is as wide as its columns need and as tall as they are; an outside area keeps the size it was given.
  const sized = new Map<number, Box>();
  for (const area of areas) {
    const box = saved.get(area.id)!;
    const size = sizes.get(area.id)!;
    sized.set(
      area.id,
      area.kind === "floor" ? { ...box, width: wholeCells(size.width), height: wholeCells(size.height) } : box,
    );
  }

  return { boxes: settleBoxes({ areas, saved, sized }), positions };
}

/**
 * Stacks a floor's devices in its two columns, south on the left and north on the right, from the top down and never
 * on top of each other, so a switch dropped anywhere on a floor snaps into place. A device's column is its `side`, else
 * the half its saved position is in; its place in the column is the order of the saved heights (`y`), so dragging a
 * switch above another one puts it before it. Devices with no position yet go at the bottom, nearest the core first,
 * and without a side into the shorter column. An AP sharing the floor with its switch sits beside it, on the outer side.
 *
 * Writes the positions and returns the floor's size: wide enough for its widest device, as tall as its longer column.
 */
function stackFloor({
  members,
  positions,
  widths,
  depth,
  parentOf,
  width: savedWidth,
  linkCounts,
}: AreaContext & { width: number; linkCounts: ReadonlyMap<number, number> }): { width: number; height: number } {
  const stacked = members.filter((device) => !parentOf(device));
  const besideCount = new Map<number, number>();
  for (const device of members) {
    const parent = parentOf(device);
    if (parent) besideCount.set(parent.id, (besideCount.get(parent.id) ?? 0) + 1);
  }
  const widest = Math.max(0, ...stacked.map((device) => deviceSize(device, widths).width));
  // Whole grid cells before the columns are placed, so the north one is from the middle of the floor as drawn.
  const width = wholeCells(Math.max(savedWidth, 2 * (SOUTH_X + NORTH_X_FROM_MIDDLE + widest)));
  const columnX: Record<DeviceSide, number> = { south: SOUTH_X, north: width / 2 + NORTH_X_FROM_MIDDLE };

  /** The room a device takes in its column: its box (taller with many ports), or the APs beside it. */
  const slotHeight = (device: MapDevice) => {
    const box = Math.max(deviceSize(device, widths).height, ((linkCounts.get(device.id) ?? 0) + 1) * PORT_SPACING);
    const aps = (besideCount.get(device.id) ?? 0) * (AP_SIZE.height + AP_SPACING);
    return Math.max(box, aps);
  };

  /*------ Columns ------*/
  const columns: Record<DeviceSide, MapDevice[]> = { south: [], north: [] };
  const columnHeight = (side: DeviceSide) =>
    columns[side].reduce((sum, device) => sum + slotHeight(device) + STACK_GAP, 0);
  const savedPositions = stacked
    .filter((device) => positions.has(device.id))
    .toSorted((a, b) => positions.get(a.id)!.y - positions.get(b.id)!.y || a.name.localeCompare(b.name));
  for (const device of savedPositions) {
    const position = positions.get(device.id)!;
    const half = position.x + deviceSize(device, widths).width / 2 < savedWidth / 2 ? "south" : "north";
    columns[device.side ?? half].push(device);
  }
  const newcomers = stacked
    .filter((device) => !positions.has(device.id))
    .toSorted((a, b) => (depth.get(a.id) ?? 0) - (depth.get(b.id) ?? 0) || a.name.localeCompare(b.name));
  for (const device of newcomers) {
    columns[device.side ?? (columnHeight("south") <= columnHeight("north") ? "south" : "north")].push(device);
  }

  /*------ Stacking ------*/
  let bottom = 0;
  for (const side of DEVICE_SIDES) {
    let y = FLOOR_TOP;
    for (const device of columns[side]) {
      positions.set(device.id, { x: columnX[side], y });
      bottom = Math.max(bottom, y + slotHeight(device));
      y += slotHeight(device) + STACK_GAP;
    }
  }

  /*------ APs Beside Their Switch ------*/
  bottom = Math.max(bottom, placeBeside({ members, positions, widths, parentOf, floorWidth: width }));
  return { width, height: Math.max(FLOOR_MIN_HEIGHT, bottom + FLOOR_BOTTOM) };
}

/**
 * An outside area: devices stay where they were saved. What has no position goes below the column's saved ones (the
 * shorter column when it has no side), nearest the core first; an AP beside its switch. Returns the size the area would
 * need, used when it has no box yet.
 */
function placeFree({ members, positions, widths, depth, parentOf }: AreaContext): { width: number; height: number } {
  const columnBottom: Record<DeviceSide, number> = { south: FLOOR_TOP, north: FLOOR_TOP };
  for (const device of members) {
    const position = positions.get(device.id);
    if (!position || device.kind === "ap") continue;
    const column = position.x + SWITCH_SIZE.width / 2 < FLOOR_WIDTH / 2 ? "south" : "north";
    columnBottom[column] = Math.max(columnBottom[column], position.y + ROW);
  }

  const unplaced = members
    .filter((device) => !positions.has(device.id))
    .toSorted((a, b) => (depth.get(a.id) ?? 0) - (depth.get(b.id) ?? 0) || a.name.localeCompare(b.name));
  for (const device of unplaced.filter((entry) => !parentOf(entry))) {
    const column = device.side ?? (columnBottom.south <= columnBottom.north ? "south" : "north");
    positions.set(device.id, { x: COLUMN_X[column], y: columnBottom[column] });
    columnBottom[column] += ROW;
  }

  const bottom = Math.max(
    Math.max(columnBottom.south, columnBottom.north) - ROW + SWITCH_SIZE.height,
    placeBeside({
      members: unplaced,
      positions,
      widths,
      parentOf,
      floorWidth: FLOOR_WIDTH,
    }),
  );
  return { width: FLOOR_WIDTH, height: Math.max(FLOOR_MIN_HEIGHT, bottom + FLOOR_BOTTOM) };
}

type AreaContext = {
  members: MapDevice[];
  positions: Map<number, Point>;
  widths: DeviceWidths;
  depth: ReadonlyMap<number, number>;
  /** The switch an AP is drawn beside: its parent, when they share the area. */
  parentOf: (device: MapDevice) => MapDevice | undefined;
};

/**
 * Puts each AP of `members` that has a parent in the area beside it, on the floor's outer side, one under another.
 * Returns the bottom of the lowest one (0 when there are none).
 */
function placeBeside({
  members,
  positions,
  widths,
  parentOf,
  floorWidth,
}: Pick<AreaContext, "members" | "positions" | "widths" | "parentOf"> & { floorWidth: number }): number {
  const besideParent = new Map<number, number>();
  let bottom = 0;
  for (const device of members) {
    const parent = parentOf(device);
    const parentPosition = parent && positions.get(parent.id);
    if (!parent || !parentPosition) continue;
    const index = besideParent.get(parent.id) ?? 0;
    besideParent.set(parent.id, index + 1);
    const outerLeft = parentPosition.x + SWITCH_SIZE.width / 2 < floorWidth / 2;
    const y = parentPosition.y + (SWITCH_SIZE.height - AP_SIZE.height) / 2 + index * (AP_SIZE.height + AP_SPACING);
    // On the left it grows leftwards, so a long name keeps its distance from the switch.
    const x = outerLeft
      ? parentPosition.x - AP_GAP - deviceSize(device, widths).width
      : parentPosition.x + deviceSize(parent, widths).width + AP_GAP;
    positions.set(device.id, { x, y });
    bottom = Math.max(bottom, y + AP_SIZE.height);
  }
  return bottom;
}

/**
 * Stacks the floors like the building: a floor sits right on the floor above it (the nearest one higher up that shares
 * some of its width), so a floor grows and shrinks with its devices and the ones below follow, and dropping a floor
 * over two others puts it between them (by their middles, like a sorted list). A floor with none above stays where it
 * was saved. An outside area only moves down when something above it would cover it.
 */
function settleBoxes({
  areas,
  saved,
  sized,
}: {
  areas: MapArea[];
  saved: ReadonlyMap<number, Box>;
  sized: ReadonlyMap<number, Box>;
}): Map<number, Box> {
  const kinds = new Map(areas.map((area) => [area.id, area.kind]));
  const middle = (id: number) => saved.get(id)!.y + saved.get(id)!.height / 2;
  const order = [...saved.keys()].toSorted((a, b) => middle(a) - middle(b) || saved.get(a)!.x - saved.get(b)!.x);
  const settled = new Map<number, Box>();
  for (const id of order) {
    const box = sized.get(id)!;
    const isFloor = kinds.get(id) === "floor";
    const above = [...settled]
      .filter(
        ([other, { x, width }]) =>
          (!isFloor || kinds.get(other) === "floor") && x < box.x + box.width && x + width > box.x,
      )
      .at(-1)?.[1];
    const y = !above ? box.y : isFloor ? above.y + above.height : Math.max(box.y, above.y + above.height);
    settled.set(id, { ...box, y });
  }
  return settled;
}

/*===== Graph =====*/
/** Where a link end is drawn: on a device node, as a stub, or not at all (a device nobody has placed yet). */
type End =
  | { kind: "node"; device: MapDevice; port: string | null; members?: string[] }
  | { kind: "stub"; data: StubEndData; device: MapDevice | null }
  | { kind: "none" };

const isCore = (device: MapDevice | undefined) => device?.kind === "core";

export function buildMapGraph({
  snapshot,
  filters,
  widths = new Map(),
}: {
  snapshot: MapSnapshot;
  filters: MapFilters;
  widths?: DeviceWidths;
}): {
  nodes: MapNode[];
  edges: MapEdge[];
} {
  const { building, buildings, areas } = snapshot;
  const devicesById = new Map(snapshot.devices.map((device) => [device.id, device]));
  const own = snapshot.devices.filter((device) => device.buildingId === building.id);

  /*------ What Is Drawn ------*/
  const hidden = (device: MapDevice) => !filters.aps && device.kind === "ap";
  const drawn = own.filter((device) => isPlaced(device) && !isStubCore(device) && !hidden(device));
  const drawnIds = new Set(drawn.map((device) => device.id));
  const deviceOf = (id: number | null) => (id === null ? undefined : devicesById.get(id));
  /** Lines on each device's sides, which make its slot taller: a link to a core is a cap on its top edge instead. */
  const linkCounts = new Map<number, number>();
  for (const link of snapshot.links) {
    if (isCore(deviceOf(link.aDeviceId)) || isCore(deviceOf(link.bDeviceId))) continue;
    for (const id of [link.aDeviceId, link.bDeviceId])
      if (id !== null) linkCounts.set(id, (linkCounts.get(id) ?? 0) + 1);
  }
  const { boxes, positions } = layOut({ areas, devices: drawn, widths, linkCounts });

  const absolute = (device: MapDevice): Point => {
    const position = positions.get(device.id)!;
    const box = device.areaId === null ? undefined : boxes.get(device.areaId);
    return box ? { x: box.x + position.x, y: box.y + position.y } : position;
  };
  const centerX = (device: MapDevice) => absolute(device).x + deviceSize(device, widths).width / 2;
  const dim = (state: DeviceState) => filters.problems && !isProblem(state);

  /*------ Link Ends ------*/
  const endOf = (link: MapLink, end: "a" | "b"): End => {
    const id = end === "a" ? link.aDeviceId : link.bDeviceId;
    const port = end === "a" ? link.aPort : link.bPort;
    const device = deviceOf(id);
    if (!device) return { kind: "stub", device: null, data: { kind: "label", label: link.bLabel ?? "?" } };
    if (drawnIds.has(device.id)) return { kind: "node", device, port, members: link.members?.[end] };
    // Only a device somebody has placed on its building's map gets a line (`isPlaced`).
    if (device.buildingId !== null && device.buildingId !== building.id && isPlaced(device)) {
      const buildingName = buildings.find((entry) => entry.id === device.buildingId)?.name ?? "";
      return { kind: "stub", device, data: { kind: "building", device, buildingId: device.buildingId, buildingName } };
    }
    return { kind: "none" };
  };

  /** The side of `device` a line to `other` leaves from: toward it, or the column's inner side when it's above or below. */
  const sideToward = (device: MapDevice, other: MapDevice): Side => {
    const dx = centerX(other) - centerX(device);
    if (Math.abs(dx) > SWITCH_SIZE.width / 2) return dx < 0 ? "left" : "right";
    return device.side === "north" ? "left" : "right";
  };

  /*------ Ports, Stubs and Uplinks ------*/
  type PendingPort = { nodeId: string; handle: string; label: string; side: Side; sortY: number };
  type PendingStub = {
    id: string;
    /** The device node it hangs off, and that node's handle for this link. */
    parent: { nodeId: string; handle: string };
    data: StubNodeData;
  };
  const ports: PendingPort[] = [];
  const stubs: PendingStub[] = [];
  const uplinks = new Map<number, UplinkTag[]>();
  const edges: MapEdge[] = [];

  const stubData = (end: Extract<End, { kind: "stub" }>, handle: string, side: Side): StubNodeData =>
    ({ ...end.data, handle, side, dimmed: dim(end.device?.state ?? "up") }) as StubNodeData;

  for (const link of snapshot.links) {
    const devices = { a: deviceOf(link.aDeviceId), b: deviceOf(link.bDeviceId) };
    if ([devices.a, devices.b].some((device) => device && hidden(device))) continue;
    const level = linkLevel(
      link,
      [devices.a, devices.b].some((device) => device && isProblem(device.state)),
    );
    const aName = devices.a?.name ?? "?";
    const bName = devices.b?.name ?? link.bLabel ?? "?";
    const name = `${aName} ${link.aPort} – ${bName} ${link.bPort ?? ""}`.trim();

    /*------ To a Core: an Uplink Cap ------*/
    // Whichever end is the core, the other end gets the cap when it's drawn here; a core-to-core link isn't drawn.
    const coreEnd = isCore(devices.b) ? "b" : isCore(devices.a) ? "a" : null;
    if (coreEnd) {
      const switchEnd = coreEnd === "a" ? "b" : "a";
      const self = devices[switchEnd];
      if (!self || isCore(self) || !drawnIds.has(self.id)) continue;
      const tag: UplinkTag = {
        link,
        port: portLabel(switchEnd === "a" ? link.aPort : link.bPort, link.members?.[switchEnd]),
        core: devices[coreEnd]!,
        corePort: portLabel(coreEnd === "a" ? link.aPort : link.bPort, link.members?.[coreEnd]),
        level,
        name,
      };
      uplinks.set(self.id, [...(uplinks.get(self.id) ?? []), tag]);
      continue;
    }

    const ends = { a: endOf(link, "a"), b: endOf(link, "b") };
    const handle = (end: "a" | "b") => `${link.id}-${end}`;
    const nodeIds = { a: `stub-${link.id}-a`, b: `stub-${link.id}-b` };
    let labelAt: LinkEdgeData["labelAt"];

    const { a, b } = ends;
    if (a.kind === "node" && b.kind === "node") {
      /*------ Device to Device ------*/
      for (const [end, self, other] of [
        ["a", a, b],
        ["b", b, a],
      ] as const) {
        nodeIds[end] = deviceNodeId(self.device.id);
        ports.push({
          nodeId: nodeIds[end],
          handle: handle(end),
          label: self.device.kind === "ap" ? "" : portLabel(self.port, self.members),
          side: sideToward(self.device, other.device),
          sortY: absolute(other.device).y,
        });
      }
    } else if ((a.kind === "node" && b.kind === "stub") || (a.kind === "stub" && b.kind === "node")) {
      /*------ Device to Stub ------*/
      const [nodeKey, stubKey] = a.kind === "node" ? (["a", "b"] as const) : (["b", "a"] as const);
      const nodeEnd = ends[nodeKey] as Extract<End, { kind: "node" }>;
      const stubEnd = ends[stubKey] as Extract<End, { kind: "stub" }>;
      const side = outerSide(nodeEnd.device);
      nodeIds[nodeKey] = deviceNodeId(nodeEnd.device.id);
      ports.push({
        nodeId: nodeIds[nodeKey],
        handle: handle(nodeKey),
        label: nodeEnd.device.kind === "ap" ? "" : portLabel(nodeEnd.port, nodeEnd.members),
        side,
        // Above whatever else leaves this side: the tag sits right beside the port.
        sortY: absolute(nodeEnd.device).y - 1,
      });
      stubs.push({
        id: nodeIds[stubKey],
        parent: { nodeId: nodeIds[nodeKey], handle: handle(nodeKey) },
        // The stub's handle faces the device.
        data: stubData(stubEnd, handle(stubKey), side === "left" ? "right" : "left"),
      });
      // The tag runs outward from its handle: the label's centre is half a tag that way, and above it.
      labelAt = {
        end: stubKey === "a" ? "source" : "target",
        dx: side === "left" ? -STUB_SIZE.width / 2 : STUB_SIZE.width / 2,
        dy: -(STUB_SIZE.height / 2 + 10),
      };
    } else {
      // Neither end is drawn here, or one end nobody has placed yet.
      continue;
    }

    edges.push({
      id: `link-${link.id}`,
      source: nodeIds.a,
      sourceHandle: handle("a"),
      target: nodeIds.b,
      targetHandle: handle("b"),
      type: "traffic",
      data: { link, level, name, labelAt },
      className: `map-edge-${level}`,
      style: {
        strokeWidth:
          hasTraffic(level) && link.traffic ? strokeWidth(Math.max(link.traffic.downBps, link.traffic.upBps)) : 1.5,
      },
      focusable: false,
    });
  }

  /*------ Handle Offsets ------*/
  // Each side's ports are spread evenly along it, in the order of what they lead to (top first), so lines don't cross.
  // A switch with more ports on one side than its box has room for grows taller (s_413's four on the diagram).
  const portGroups = groupBy(ports, (port) => `${port.nodeId}|${port.side}`);
  const heights = new Map<string, number>();
  for (const [key, group] of portGroups) {
    const nodeId = key.split("|")[0];
    const { height } = deviceSize(devicesById.get(Number(nodeId.slice("device-".length)))!, widths);
    heights.set(nodeId, Math.max(heights.get(nodeId) ?? height, (group.length + 1) * PORT_SPACING));
  }
  const handlesByNode = new Map<string, PortHandle[]>();
  for (const [key, group] of portGroups) {
    const [nodeId, side] = key.split("|") as [string, Side];
    const height = heights.get(nodeId)!;
    const list = handlesByNode.get(nodeId) ?? [];
    group
      .toSorted((first, second) => first.sortY - second.sortY)
      .forEach((port, index) =>
        list.push({ id: port.handle, label: port.label, side, offset: (height * (index + 1)) / (group.length + 1) }),
      );
    handlesByNode.set(nodeId, list);
  }

  /*------ Nodes ------*/
  // Parents before children: React Flow places a child relative to a parent it has already seen.
  // Floors from the top of the canvas down: a floor's name sits on its top edge, over the floor above, and floors share
  // one z-index, so it must be drawn after that floor or the floor's tint covers its upper half.
  const floorNodes: FloorNode[] = areas
    .filter((area) => boxes.has(area.id))
    .toSorted((first, second) => boxes.get(first.id)!.y - boxes.get(second.id)!.y)
    .map((area) => {
      const box = boxes.get(area.id)!;
      return {
        id: floorNodeId(area.id),
        type: "floor",
        position: { x: box.x, y: box.y },
        width: box.width,
        height: box.height,
        data: { areaId: area.id, name: area.name, kind: area.kind },
        selectable: false,
        focusable: false,
        zIndex: -1,
      };
    });

  const deviceNodes: DeviceNode[] = drawn.map((device) => ({
    id: deviceNodeId(device.id),
    type: "device",
    position: positions.get(device.id)!,
    ...(device.areaId !== null && boxes.has(device.areaId) ? { parentId: floorNodeId(device.areaId) } : {}),
    width: deviceSize(device, widths).width,
    height: heights.get(deviceNodeId(device.id)) ?? deviceSize(device, widths).height,
    data: {
      device,
      ports: handlesByNode.get(deviceNodeId(device.id)) ?? [],
      uplinks: uplinks.get(device.id) ?? [],
      dimmed: dim(device.state),
    },
  }));

  // A device's stubs on one side are spread around their ports, so two of them never sit on top of each other.
  const siblingsOf = groupBy(stubs, (stub) => `${stub.parent.nodeId}|${stub.data.side}`);
  const stubNodes: StubNode[] = stubs.map((stub) => {
    const base = {
      id: stub.id,
      type: "stub" as const,
      width: STUB_SIZE.width,
      height: STUB_SIZE.height,
      data: stub.data,
      draggable: false,
    };
    const { nodeId, handle } = stub.parent;
    const port = handlesByNode.get(nodeId)?.find((entry) => entry.id === handle);
    const { width } = deviceSize(devicesById.get(Number(nodeId.slice("device-".length)))!, widths);
    const siblings = siblingsOf.get(`${nodeId}|${stub.data.side}`) ?? [stub];
    const spread = (siblings.indexOf(stub) - (siblings.length - 1) / 2) * (STUB_SIZE.height + 10);
    const y = (port?.offset ?? 0) - STUB_SIZE.height / 2 + spread;
    // A stub whose handle faces right sits to the device's left, and the other way round.
    const x = stub.data.side === "right" ? -STUB_SIZE.width - STUB_GAP : width + STUB_GAP;
    return { ...base, parentId: nodeId, position: { x, y } };
  });

  return { nodes: [...floorNodes, ...deviceNodes, ...stubNodes], edges };
}

/** `Map.groupBy`, which the ES2023 lib this project targets doesn't have yet. */
function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const name = key(item);
    groups.set(name, [...(groups.get(name) ?? []), item]);
  }
  return groups;
}
