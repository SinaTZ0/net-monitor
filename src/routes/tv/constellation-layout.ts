import { utilisation, utilisationLevel } from "#/lib/traffic";
import type { UtilisationLevel } from "#/lib/traffic";
import type { MapDevice, MapLink, MapSnapshot } from "#/orpc/map/contract";

/*===== Constellation Layout =====*/
// The wall screen's network at a glance: the whole campus as one ring of switches around its core. The main core sits
// in the middle; a building's own core on an inner ring, in the middle of its building's arc. Every switch has a place
// on the outer ring, its name pointing outward, in the order of the tree, so a switch behind another sits beside it and
// their link is a short arch inside the ring. Access points are small points flanking their switch. Each building is a
// sector of the circle. Pure, so the layout is the same on the server and in the browser, and from one refresh to the
// next: angles come from the tree's shape and names, never from time.

/** The drawing's square, in its own units: the SVG scales it to the panel. */
export const VIEW = 1000;
const CENTER = VIEW / 2;
/** The switches' ring; beyond it their names, then the buildings' arcs. */
export const OUTER = 322;
/** The buildings' own cores. */
export const CORE_RING = 150;
/** The buildings' arcs, past the longest name. */
export const SECTOR_RING = 466;
/** How far inside the ring a link between two switches on it bows, at most. */
const ARCH = 64;
/** A name's size at most and at least; below the least the circle is too crowded for names. */
const LABEL_MAX = 13;
const LABEL_MIN = 7.5;

export type NodePlace = "hub" | "core" | "ring" | "satellite";

export type ConstellationNode = {
  device: MapDevice;
  x: number;
  y: number;
  /** In radians, clockwise from the top. */
  angle: number;
  place: NodePlace;
  /** Links from the hub: when it pops on as the screen opens. */
  depth: number;
  /** Its name, or null when it goes without (access points, a crowded circle). */
  label: Label | null;
};

/** A name: at a point, turned by `rotate` degrees about it, running away from the point by `anchor`. */
export type Label = { x: number; y: number; rotate: number; anchor: "start" | "end" | "middle"; size: number };

export type ConstellationEdge = {
  key: string;
  /** From the parent (toward the core) to the child. */
  path: string;
  /** The same curve from the child back to the parent, which the upward traffic follows. */
  reverse: string;
  /** The child's depth: when the link draws itself as the screen opens. */
  depth: number;
  link: MapLink | null;
  level: UtilisationLevel | null;
  /** Away from the core, and toward it. Zero when there is no fresh sample. */
  downBps: number;
  upBps: number;
};

export type ConstellationSector = {
  id: number;
  name: string;
  /** Its place in the campus order: its colour. */
  index: number;
  /** The arc drawn beyond the names. */
  arc: string;
};

export type Constellation = {
  nodes: ConstellationNode[];
  edges: ConstellationEdge[];
  sectors: ConstellationSector[];
  /** The guide rings' radii. */
  rings: number[];
  /** The device in the middle; null when several trees share no link (the middle is then empty). */
  hub: ConstellationNode | null;
  /** The deepest device's depth: the last to draw itself. */
  depth: number;
};

type TreeNode = { device: MapDevice; children: TreeNode[]; building: number };

const byName = (a: TreeNode, b: TreeNode) => a.device.name.localeCompare(b.device.name, "en", { numeric: true });

/**
 * Lays the buildings' own devices out round the campus core. Each device hangs from its `parentDeviceId`; a tree whose
 * root has a link into a bigger tree (a building's core linked to the campus core) hangs from that link's far end, so
 * the campus is one tree around one hub.
 */
export function layoutConstellation(snapshots: MapSnapshot[]): Constellation {
  /*------ Devices and Links ------*/
  const buildingOrder = new Map(snapshots.map((snapshot, index) => [snapshot.building.id, index]));
  const devices = new Map<number, MapDevice>();
  const links = new Map<number, MapLink>();
  for (const snapshot of snapshots) {
    for (const device of snapshot.devices) {
      if (device.buildingId === snapshot.building.id) devices.set(device.id, device);
    }
    for (const link of snapshot.links) links.set(link.id, link);
  }

  /*------ Tree ------*/
  const nodes = new Map<number, TreeNode>(
    [...devices.values()].map((device) => [
      device.id,
      { device, children: [], building: buildingOrder.get(device.buildingId ?? -1) ?? 0 },
    ]),
  );
  const parentOf = new Map<number, number>();
  for (const node of nodes.values()) {
    const parent = node.device.parentDeviceId;
    if (parent !== null && nodes.has(parent) && !createsLoop({ parentOf, child: node.device.id, parent })) {
      parentOf.set(node.device.id, parent);
    }
  }

  // Roots, biggest tree first: a smaller tree linked into a bigger one hangs from it.
  const rootOf = (id: number): number => {
    let current = id;
    while (parentOf.has(current)) current = parentOf.get(current)!;
    return current;
  };
  const sizes = new Map<number, number>();
  for (const id of nodes.keys()) sizes.set(rootOf(id), (sizes.get(rootOf(id)) ?? 0) + 1);
  const roots = [...sizes.keys()].toSorted(
    (a, b) => sizes.get(b)! - sizes.get(a)! || byName(nodes.get(a)!, nodes.get(b)!),
  );
  for (const root of roots.slice(1)) {
    const link = [...links.values()].find((candidate) => {
      const other = otherEnd(candidate, root);
      return other !== null && nodes.has(other) && rootOf(other) !== root;
    });
    if (link) parentOf.set(root, otherEnd(link, root)!);
  }

  for (const [child, parent] of parentOf) nodes.get(parent)!.children.push(nodes.get(child)!);
  const tops = [...nodes.values()].filter((node) => !parentOf.has(node.device.id));
  for (const node of nodes.values()) node.children.sort((a, b) => a.building - b.building || byName(a, b));
  tops.sort((a, b) => a.building - b.building || byName(a, b));
  const hubNode = tops.length === 1 ? tops[0] : null;

  /*------ Places ------*/
  // A core is a hub of its own on the inner ring; an access point hanging from a switch flanks it; everything else
  // takes a place on the ring.
  const placeOf = (node: TreeNode): NodePlace => {
    if (node === hubNode) return "hub";
    if (node.device.kind === "core") return "core";
    const parent = parentOf.get(node.device.id);
    const parentKind = parent === undefined ? null : nodes.get(parent)!.device.kind;
    return node.device.kind === "ap" && (parentKind === "switch" || parentKind === "other") ? "satellite" : "ring";
  };

  /*------ Order on the Ring ------*/
  // The tree in order, each device before what hangs from it: a switch's chain sits beside it. A gap of one and a half
  // places between buildings, so each reads as its own sector.
  const GAP = 1.5;
  const sequence: { node: TreeNode; depth: number; at: number }[] = [];
  let cursor = 0;
  let lastBuilding: number | null = null;
  const walk = (node: TreeNode, depth: number) => {
    const place = placeOf(node);
    if (place === "ring") {
      if (lastBuilding !== null && lastBuilding !== node.building) cursor += GAP;
      lastBuilding = node.building;
      sequence.push({ node, depth, at: cursor + 0.5 });
      cursor += node.device.kind === "ap" ? 0.6 : 1;
    } else if (place !== "hub") {
      sequence.push({ node, depth, at: -1 });
    }
    for (const child of node.children) walk(child, depth + 1);
  };
  for (const top of tops) walk(top, hubNode ? 0 : 1);
  // The gap between the last building and the first, across the top.
  const total = cursor + (snapshots.length > 1 && sequence.length > 0 ? GAP : 0);
  const perPlace = total > 0 ? (2 * Math.PI) / total : 0;
  const offset = snapshots.length > 1 ? (GAP * perPlace) / 2 : 0;

  // Names as large as the space between two places allows.
  const labelSize = Math.min(LABEL_MAX, perPlace * OUTER * 0.85);

  /*------ Positions ------*/
  const placed = new Map<number, ConstellationNode>();
  for (const { node, depth, at } of sequence) {
    if (at < 0) continue;
    const angle = offset + at * perPlace;
    placed.set(node.device.id, {
      device: node.device,
      ...polar(OUTER, angle),
      angle,
      place: "ring",
      depth,
      label: ringLabel({ device: node.device, angle, size: labelSize }),
    });
  }

  // A core in the middle of the places below it; an access point beside its switch, alternately either side, a step
  // further out each pair.
  const below = (node: TreeNode): number[] =>
    node.children.flatMap((child) => [
      ...(placed.has(child.device.id) ? [placed.get(child.device.id)!.angle] : []),
      ...below(child),
    ]);
  const satellites = new Map<number, number>();
  for (const { node, depth, at } of sequence.toReversed()) {
    if (at >= 0) continue;
    const place = placeOf(node);
    if (place === "core") {
      const angles = below(node);
      const angle = angles.length > 0 ? meanAngle(angles) : 0;
      placed.set(node.device.id, {
        device: node.device,
        ...polar(CORE_RING, angle),
        angle,
        place,
        depth,
        label: { ...polar(CORE_RING + 30, angle), rotate: 0, anchor: "middle", size: 14 },
      });
    }
  }
  for (const { node, depth, at } of sequence) {
    if (at >= 0 || placeOf(node) !== "satellite") continue;
    const parentId = parentOf.get(node.device.id)!;
    const parent = placed.get(parentId);
    if (!parent) continue;
    const index = satellites.get(parentId) ?? 0;
    satellites.set(parentId, index + 1);
    const side = index % 2 === 0 ? -1 : 1;
    const angle = parent.angle + side * perPlace * 0.3;
    placed.set(node.device.id, {
      device: node.device,
      ...polar(OUTER + 12 + Math.floor(index / 2) * 11, angle),
      angle,
      place: "satellite",
      depth,
      label: null,
    });
  }

  let hub: ConstellationNode | null = null;
  if (hubNode) {
    hub = {
      device: hubNode.device,
      x: CENTER,
      y: CENTER,
      angle: 0,
      place: "hub",
      depth: 0,
      label: { x: CENTER, y: CENTER + 62, rotate: 0, anchor: "middle", size: 16 },
    };
    placed.set(hubNode.device.id, hub);
  }

  /*------ Edges ------*/
  const linkBetween = (a: number, b: number) =>
    [...links.values()].find(
      (link) => (link.aDeviceId === a && link.bDeviceId === b) || (link.aDeviceId === b && link.bDeviceId === a),
    ) ?? null;
  const edges: ConstellationEdge[] = [];
  for (const [childId, parentId] of parentOf) {
    const child = placed.get(childId);
    const parent = placed.get(parentId);
    if (!child || !parent) continue;
    const link = linkBetween(childId, parentId);
    const traffic = link?.traffic ?? null;
    // Down is away from the core: from the parent to the child, whichever end the link stores as `a`.
    const flipped = link !== null && link.aDeviceId === parentId;
    const downBps = traffic ? (flipped ? traffic.upBps : traffic.downBps) : 0;
    const upBps = traffic ? (flipped ? traffic.downBps : traffic.upBps) : 0;
    const share = traffic ? utilisation({ bps: Math.max(downBps, upBps), speedMbps: traffic.speedMbps }) : null;
    edges.push({
      key: `${parentId}-${childId}`,
      path: curve({ from: parent, to: child }),
      reverse: curve({ from: child, to: parent }),
      depth: child.depth,
      link,
      level: share === null ? null : utilisationLevel(share),
      downBps,
      upBps,
    });
  }

  /*------ Sectors ------*/
  const sectors: ConstellationSector[] = [];
  snapshots.forEach((snapshot, index) => {
    const angles = [...placed.values()]
      .filter((node) => node.place === "ring" && node.device.buildingId === snapshot.building.id)
      .map((node) => node.angle);
    if (angles.length === 0) return;
    const pad = 0.45 * perPlace;
    sectors.push({
      id: snapshot.building.id,
      name: snapshot.building.name,
      index,
      arc: arcPath({ r: SECTOR_RING, from: Math.min(...angles) - pad, to: Math.max(...angles) + pad }),
    });
  });

  const all = [...placed.values()];
  const rings = [...(all.some((node) => node.place === "core") ? [CORE_RING] : []), OUTER];
  return {
    nodes: all,
    edges,
    sectors,
    rings,
    hub,
    depth: Math.max(0, ...all.map((node) => node.depth)),
  };
}

/*===== Labels =====*/

/**
 * A switch's name, pointing outward from the ring and turned so it reads left to right on both halves of the circle.
 * An access point on the ring goes without: they are many, and their switch names the place.
 */
function ringLabel({ device, angle, size }: { device: MapDevice; angle: number; size: number }): Label | null {
  if (device.kind === "ap" || size < LABEL_MIN) return null;
  const point = polar(OUTER + 13, angle);
  const degrees = (angle * 180) / Math.PI - 90;
  const left = Math.sin(angle) < 0;
  return {
    ...point,
    rotate: round(left ? degrees + 180 : degrees),
    anchor: left ? "end" : "start",
    size: round(size),
  };
}

/*===== Geometry =====*/

/**
 * A point at radius `r` and `angle` radians clockwise from the top. Rounded: the server's and the browser's sine can
 * differ in the last digits, and the drawing must hydrate as the server drew it.
 */
export function polar(r: number, angle: number) {
  return { x: round(CENTER + r * Math.sin(angle)), y: round(CENTER - r * Math.cos(angle)) };
}

/** The signed difference between two angles, the short way round. */
function angleBetween(a: number, b: number): number {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}

/** The average of angles, round the circle (so the mean of just under 2π and just over 0 is 0, not π). */
function meanAngle(angles: number[]): number {
  const x = angles.reduce((sum, angle) => sum + Math.sin(angle), 0);
  const y = angles.reduce((sum, angle) => sum + Math.cos(angle), 0);
  return Math.atan2(x, y);
}

/**
 * A link's curve. Between two places on the ring it bows inward, an arch under the names; to an access point beside
 * its switch it is straight; otherwise it goes out from
 * the inner end, round at the middle radius, and in to the outer end, as a radial tree draws it.
 */
function curve({ from, to }: { from: ConstellationNode; to: ConstellationNode }): string {
  // An access point is a step from its switch: a straight line.
  if (from.place === "satellite" || to.place === "satellite") return `M${from.x},${from.y}L${to.x},${to.y}`;
  const r0 = Math.hypot(from.x - CENTER, from.y - CENTER);
  const r1 = Math.hypot(to.x - CENTER, to.y - CENTER);
  if (from.place !== "hub" && to.place !== "hub" && Math.abs(r0 - r1) < 40) {
    // A bridge under the names, deeper the farther apart: two neighbours get a low one, a long hop a high one.
    const between = angleBetween(from.angle, to.angle);
    const depth = Math.min(ARCH, Math.abs(between) * OUTER * 0.9);
    const control = polar(Math.min(r0, r1) - depth, from.angle + between / 2);
    return `M${from.x},${from.y}Q${control.x},${control.y} ${to.x},${to.y}`;
  }
  const middle = (r0 + r1) / 2;
  // The hub has no angle of its own: its links leave toward the far end.
  const a0 = from.place === "hub" ? to.angle : from.angle;
  const a1 = to.place === "hub" ? from.angle : to.angle;
  const c1 = polar(middle, a0);
  const c2 = polar(middle, a1);
  return `M${from.x},${from.y}C${c1.x},${c1.y} ${c2.x},${c2.y} ${to.x},${to.y}`;
}

function arcPath({ r, from, to }: { r: number; from: number; to: number }): string {
  const start = polar(r, from);
  const end = polar(r, to);
  const large = to - from > Math.PI ? 1 : 0;
  return `M${start.x},${start.y}A${r},${r} 0 ${large} 1 ${end.x},${end.y}`;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

/*===== Tree Helpers =====*/

function otherEnd(link: MapLink, id: number): number | null {
  if (link.aDeviceId === id) return link.bDeviceId;
  if (link.bDeviceId === id) return link.aDeviceId;
  return null;
}

/** Whether hanging `child` from `parent` would close a loop: bad data must not hang the layout. */
function createsLoop({
  parentOf,
  child,
  parent,
}: {
  parentOf: Map<number, number>;
  child: number;
  parent: number;
}): boolean {
  let current: number | undefined = parent;
  for (let steps = 0; current !== undefined && steps < 10_000; steps++) {
    if (current === child) return true;
    current = parentOf.get(current);
  }
  return false;
}

/*===== Callouts =====*/

export type CalloutPlace = { node: ConstellationNode; x: number; y: number; anchor: "start" | "end" | "middle" };

/** A callout's size in the drawing's units, about: a hostname in large type over one line of state and time. */
const CALLOUT = { width: 230, height: 62 };

/**
 * Where each device in trouble gets its callout: just outside it, pointing away from the core (below the hub for the
 * hub); when that spot covers a callout placed before it or the key in a top corner, the next spot out, or in toward
 * the core, that is free and still on the drawing. Neighbours that fail together (a switch and the one behind it) then
 * fan out instead of piling up.
 */
export function placeCallouts(nodes: ConstellationNode[]): CalloutPlace[] {
  // The buildings' key may reach into the drawing's top corner when the stage is square (on the reading start, so
  // either one).
  const corners: Box[] = [
    { left: -40, right: 300, top: -40, bottom: 90 },
    { left: VIEW - 300, right: VIEW + 40, top: -40, bottom: 90 },
  ];
  const placed: { place: CalloutPlace; box: Box }[] = [];
  const taken = (box: Box) => [...corners, ...placed.map((other) => other.box)].some((other) => overlaps(other, box));
  for (const node of nodes.toSorted((a, b) => a.angle - b.angle)) {
    const dx = node.x - CENTER;
    const dy = node.y - CENTER;
    const length = Math.hypot(dx, dy) || 1;
    const across = dx / length;
    const anchor = node.place === "hub" || Math.abs(across) < 0.25 ? "middle" : across > 0 ? "start" : "end";
    // Out past the device first, then in toward the core, then further out; the first spot if none is free.
    const at = (push: number): CalloutPlace =>
      node.place === "hub"
        ? { node, x: node.x, y: node.y + 70 + Math.abs(push - 24), anchor }
        : { node, x: round(node.x + (dx / length) * push), y: round(node.y + (dy / length) * push), anchor };
    const candidates = [24, 70, -64, -110, 116, -156, 162].map(at).filter((candidate) => inside(boxOf(candidate)));
    const place = candidates.find((candidate) => !taken(boxOf(candidate))) ?? candidates[0] ?? at(24);
    placed.push({ place, box: boxOf(place) });
  }
  return placed.map(({ place }) => place);
}

type Box = { left: number; right: number; top: number; bottom: number };

function boxOf({ x, y, anchor }: CalloutPlace): Box {
  const left = anchor === "start" ? x : anchor === "end" ? x - CALLOUT.width : x - CALLOUT.width / 2;
  return { left, right: left + CALLOUT.width, top: y - CALLOUT.height / 2, bottom: y + CALLOUT.height / 2 };
}

/** Whether a box stays on the drawing, give or take a little past its edge. */
const inside = (box: Box) => box.left >= -30 && box.right <= VIEW + 30 && box.top >= -10 && box.bottom <= VIEW + 10;

const overlaps = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
