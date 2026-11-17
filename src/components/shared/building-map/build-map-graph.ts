import type { Edge, Node } from "@xyflow/react";

import type { AreaKind, DeviceSide, DeviceState } from "#/lib/network-constants";
import { utilisation, utilisationLevel } from "#/lib/traffic";
import type { MapArea, MapDevice, MapLink, MapSnapshot } from "#/orpc/map/contract";

/*===== Building Map Graph =====*/
// Turns `map.snapshot` into React Flow nodes and edges (PLAN.md 3.7): one group node per floor, a node per device
// inside it, and a small "stub" for each link end that isn't drawn as a node. Saved positions are used as they are, so
// the main building looks like its draw.io diagram; what has a floor but no position (the second building, a switch
// placed from the devices panel's menu) is laid out here: south column on the left, north on the right, each chain from
// the core down, APs beside their switch. A device with neither a floor nor a position isn't drawn (`isPlaced`).
//
// The canvas is always left to right (`dir="ltr"`), like the diagram, whatever the page's language.

/*------ Geometry ------*/
// The draw.io diagram's sizes, so its saved coordinates fit these nodes.
export const SWITCH_SIZE = { width: 264, height: 58 };
export const AP_SIZE = { width: 150, height: 44 };
export const STUB_SIZE = { width: 104, height: 26 };
/** A tag to the other building carries its name, so it gets more room than a port number. */
const WIDE_STUB_WIDTH = 200;
const FLOOR_WIDTH = 820;
const FLOOR_MIN_HEIGHT = 200;
const COLUMN_X: Record<DeviceSide, number> = { south: 29, north: 509 };
/** Room above the first switch for the floor's label. */
const FLOOR_TOP = 50;
const ROW = 135;
/** Between an AP and its switch: room for the core port tags that sit on the same side (`STUB_GAP` + a tag). */
const AP_GAP = 46 + 104 + 40;
const STUB_GAP = 46;
/** Room per port tag on a node's side. */
const PORT_SPACING = 22;

/*------ Node Data ------*/
export type Side = "left" | "right";

/** A port drawn on a device's edge, where a link's line starts. */
export type PortHandle = { id: string; label: string; side: Side; offset: number };

export type FloorNodeData = { areaId: number; name: string; kind: AreaKind };

export type DeviceNodeData = { device: MapDevice; ports: PortHandle[]; dimmed: boolean };

/**
 * A link end that isn't a node here: a core without a position (drawn as its port number beside the switch, like the
 * diagram's "core NN" boxes), a device in another building, or a box nobody monitors (`bLabel`) or nobody has placed.
 */
export type StubEndData =
  | { kind: "core"; device: MapDevice; port: string }
  | { kind: "building"; device: MapDevice; buildingId: number; buildingName: string }
  | { kind: "label"; label: string };

export type StubNodeData = StubEndData & {
  /** Its one handle's id, and the side it is on: facing the device or stub at the link's other end. */
  handle: string;
  side: Side;
  dimmed: boolean;
};

export type FloorNode = Node<FloorNodeData, "floor">;
export type DeviceNode = Node<DeviceNodeData, "device">;
export type StubNode = Node<StubNodeData, "stub">;
export type MapNode = FloorNode | DeviceNode | StubNode;

export type LinkEdgeData = {
  link: MapLink;
  /** An end is down, unreachable or degraded: the line is red and dashed, and shows no traffic. */
  problem: boolean;
  /** `s_413 Gi0/23 – core Gi1/0/19`: the link for screen readers and its tooltip. */
  name: string;
  /**
   * Where the traffic label goes when not at the line's middle: a link to a tag (a core port beside its switch) is too
   * short for one, so the label sits just above the tag, `dx`/`dy` from that end's handle.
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

/** The line's class: a problem, how full it is, or no traffic known. */
function edgeClass(link: MapLink, problem: boolean): string {
  if (problem) return "map-edge-problem";
  const share =
    link.traffic &&
    utilisation({ bps: Math.max(link.traffic.downBps, link.traffic.upBps), speedMbps: link.traffic.speedMbps });
  return share == null ? "map-edge-idle" : `map-edge-${utilisationLevel(share)}`;
}
type Box = Point & { width: number; height: number };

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
 * A core with no position is drawn as stubs: its ports beside each switch, as on the diagram, instead of one box that
 * every uplink would cross the map to reach.
 */
export const isStubCore = (device: MapDevice) => device.kind === "core" && device.position === null;

/**
 * Whether the device has a place on the map: a floor (laid out there when it has no position yet), or a position on
 * the canvas. One with neither waits in arrange mode's devices panel for an admin to drag it somewhere.
 */
export const isPlaced = (device: MapDevice) => device.areaId !== null || device.position !== null;

/** Stubs sit on the outer side: the building's edge, where the diagram draws its core ports. */
const outerSide = (device: MapDevice): Side => (device.side === "south" ? "left" : "right");

/*===== Layout =====*/
type Layout = {
  /** Each drawn area's box, saved or laid out. */
  boxes: Map<number, Box>;
  /** Each drawn device's position: relative to its area's box, or to the canvas without one (always saved). */
  positions: Map<number, Point>;
};

/**
 * Places what has no saved position. Within an area: switches go below the column's saved ones (the shorter column
 * when the device has no side), ordered by distance from the core; an AP goes beside its switch, on the outer side,
 * when they share the area. Areas without a box are stacked below the saved ones, highest floor first.
 */
function layOut({ areas, devices, widths }: { areas: MapArea[]; devices: MapDevice[]; widths: DeviceWidths }): Layout {
  const positions = new Map<number, Point>();
  const depth = depths(devices);
  const byId = new Map(devices.map((device) => [device.id, device]));
  for (const device of devices) if (device.position) positions.set(device.id, device.position);

  /*------ Within Each Area ------*/
  const heights = new Map<number, number>();
  for (const area of areas) {
    const members = devices.filter((device) => device.areaId === area.id);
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
    const isBesideParent = (device: MapDevice) =>
      device.kind === "ap" && device.parentDeviceId !== null && byId.get(device.parentDeviceId)?.areaId === area.id;

    for (const device of unplaced.filter((entry) => !isBesideParent(entry))) {
      const column = device.side ?? (columnBottom.south <= columnBottom.north ? "south" : "north");
      positions.set(device.id, { x: COLUMN_X[column], y: columnBottom[column] });
      columnBottom[column] += ROW;
    }

    const apsBeside = new Map<number, number>();
    let bottom = Math.max(columnBottom.south, columnBottom.north) - ROW + SWITCH_SIZE.height;
    for (const device of unplaced.filter(isBesideParent)) {
      const parent = byId.get(device.parentDeviceId!)!;
      const parentPosition = positions.get(parent.id);
      if (!parentPosition) continue;
      const index = apsBeside.get(parent.id) ?? 0;
      apsBeside.set(parent.id, index + 1);
      const outerLeft = parentPosition.x + SWITCH_SIZE.width / 2 < FLOOR_WIDTH / 2;
      const y = parentPosition.y + (SWITCH_SIZE.height - AP_SIZE.height) / 2 + index * (AP_SIZE.height + 12);
      // On the left it grows leftwards, so a long name keeps its distance from the switch.
      const x = outerLeft
        ? parentPosition.x - AP_GAP - deviceSize(device, widths).width
        : parentPosition.x + deviceSize(parent, widths).width + AP_GAP;
      positions.set(device.id, { x, y });
      bottom = Math.max(bottom, y + AP_SIZE.height);
    }
    heights.set(area.id, Math.max(FLOOR_MIN_HEIGHT, bottom + 40));
  }

  /*------ Area Boxes ------*/
  const boxes = new Map<number, Box>();
  for (const area of areas) if (area.box) boxes.set(area.id, area.box);
  const saved = [...boxes.values()];
  const left = saved.length > 0 ? Math.min(...saved.map((box) => box.x)) : 0;
  let top = saved.length > 0 ? Math.max(...saved.map((box) => box.y + box.height)) : 0;
  // Floors from the top down, then the outside areas.
  const unboxed = areas
    .filter((area) => !area.box)
    .toSorted((a, b) => Number(a.kind === "outside") - Number(b.kind === "outside") || b.sort - a.sort);
  for (const area of unboxed) {
    const height = heights.get(area.id) ?? FLOOR_MIN_HEIGHT;
    boxes.set(area.id, { x: left, y: top, width: FLOOR_WIDTH, height });
    top += height;
  }

  return { boxes, positions };
}

/*===== Graph =====*/
/** Where a link end is drawn: on a device node, or as a stub. */
type End =
  | { kind: "node"; device: MapDevice; port: string | null; members?: string[] }
  | { kind: "stub"; data: StubEndData; device: MapDevice | null };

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
  const { boxes, positions } = layOut({ areas, devices: drawn, widths });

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
    const device = id === null ? undefined : devicesById.get(id);
    if (!device) return { kind: "stub", device: null, data: { kind: "label", label: link.bLabel ?? "?" } };
    if (drawnIds.has(device.id)) return { kind: "node", device, port, members: link.members?.[end] };
    if (device.buildingId !== building.id) {
      const buildingName = buildings.find((entry) => entry.id === device.buildingId)?.name ?? "";
      return { kind: "stub", device, data: { kind: "building", device, buildingId: device.buildingId, buildingName } };
    }
    if (isStubCore(device)) {
      return { kind: "stub", device, data: { kind: "core", device, port: portLabel(port, link.members?.[end]) } };
    }
    // Not placed yet (`isPlaced`): a tag with its name until an admin puts it on the map.
    return { kind: "stub", device, data: { kind: "label", label: device.name } };
  };

  /** The side of `device` a line to `other` leaves from: toward it, or the column's inner side when it's above or below. */
  const sideToward = (device: MapDevice, other: MapDevice): Side => {
    const dx = centerX(other) - centerX(device);
    if (Math.abs(dx) > SWITCH_SIZE.width / 2) return dx < 0 ? "left" : "right";
    return device.side === "north" ? "left" : "right";
  };

  /*------ Ports and Stubs ------*/
  type PendingPort = { nodeId: string; handle: string; label: string; side: Side; sortY: number };
  type PendingStub = {
    id: string;
    /** The device node it hangs off, and that node's handle for this link; none for a pair above the map. */
    parent: { nodeId: string; handle: string } | null;
    at?: Point;
    data: StubNodeData;
  };
  const ports: PendingPort[] = [];
  const stubs: PendingStub[] = [];
  const edges: MapEdge[] = [];
  const boxList = [...boxes.values()];
  const top = Math.min(0, ...boxList.map((box) => box.y));
  const right = Math.max(FLOOR_WIDTH, ...boxList.map((box) => box.x + box.width));
  let orphans = 0;

  const stubData = (end: Extract<End, { kind: "stub" }>, handle: string, side: Side): StubNodeData =>
    ({ ...end.data, handle, side, dimmed: dim(end.device?.state ?? "up") }) as StubNodeData;

  for (const link of snapshot.links) {
    const ends = { a: endOf(link, "a"), b: endOf(link, "b") };
    if ([ends.a.device, ends.b.device].some((device) => device && hidden(device))) continue;
    const problem = [ends.a.device, ends.b.device].some((device) => device && isProblem(device.state));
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
    } else if (a.kind === "node" || b.kind === "node") {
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
      const width = stubEnd.data.kind === "core" ? STUB_SIZE.width : WIDE_STUB_WIDTH;
      labelAt = {
        end: stubKey === "a" ? "source" : "target",
        dx: side === "left" ? -width / 2 : width / 2,
        dy: -(STUB_SIZE.height / 2 + 10),
      };
    } else {
      /*------ Stub to Stub ------*/
      // Neither end is drawn here (a stub core's link to another building): a pair of stubs above the map.
      const y = top - 80 - orphans * 50;
      orphans += 1;
      stubs.push(
        {
          id: nodeIds.a,
          parent: null,
          at: { x: right - 2 * WIDE_STUB_WIDTH - 120, y },
          data: stubData(a, handle("a"), "right"),
        },
        { id: nodeIds.b, parent: null, at: { x: right - WIDE_STUB_WIDTH, y }, data: stubData(b, handle("b"), "left") },
      );
    }

    const aName = devicesById.get(link.aDeviceId)?.name ?? "?";
    const bName = link.bDeviceId === null ? (link.bLabel ?? "?") : (devicesById.get(link.bDeviceId)?.name ?? "?");
    edges.push({
      id: `link-${link.id}`,
      source: nodeIds.a,
      sourceHandle: handle("a"),
      target: nodeIds.b,
      targetHandle: handle("b"),
      type: "traffic",
      data: { link, problem, name: `${aName} ${link.aPort} – ${bName} ${link.bPort ?? ""}`.trim(), labelAt },
      className: edgeClass(link, problem),
      style: {
        strokeWidth: !problem && link.traffic ? strokeWidth(Math.max(link.traffic.downBps, link.traffic.upBps)) : 1.5,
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
    data: { device, ports: handlesByNode.get(deviceNodeId(device.id)) ?? [], dimmed: dim(device.state) },
  }));

  // A device's stubs on one side are spread around their ports, so two of them never sit on top of each other.
  const siblingsOf = groupBy(stubs, (stub) => `${stub.parent?.nodeId}|${stub.data.side}`);
  const stubNodes: StubNode[] = stubs.map((stub) => {
    const stubWidth = stub.data.kind === "core" ? STUB_SIZE.width : WIDE_STUB_WIDTH;
    const base = {
      id: stub.id,
      type: "stub" as const,
      width: stubWidth,
      height: STUB_SIZE.height,
      data: stub.data,
      draggable: false,
    };
    if (!stub.parent) return { ...base, position: stub.at! };

    const { nodeId, handle } = stub.parent;
    const port = handlesByNode.get(nodeId)?.find((entry) => entry.id === handle);
    const { width } = deviceSize(devicesById.get(Number(nodeId.slice("device-".length)))!, widths);
    const siblings = siblingsOf.get(`${nodeId}|${stub.data.side}`) ?? [stub];
    const spread = (siblings.indexOf(stub) - (siblings.length - 1) / 2) * (STUB_SIZE.height + 10);
    const y = (port?.offset ?? 0) - STUB_SIZE.height / 2 + spread;
    // A stub whose handle faces right sits to the device's left, and the other way round.
    const x = stub.data.side === "right" ? -stubWidth - STUB_GAP : width + STUB_GAP;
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
