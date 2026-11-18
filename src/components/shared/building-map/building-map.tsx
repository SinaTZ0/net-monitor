import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useReactFlow,
} from "@xyflow/react";
import type { OnConnectEnd } from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DragEvent } from "react";

import {
  buildMapGraph,
  canTakeLink,
  deviceNodeId,
  deviceSize,
  MAP_GRID,
  snapToMapGrid,
  SWITCH_SIZE,
} from "#/components/shared/building-map/build-map-graph";
import type { DeviceWidths, MapFilters, MapNode, SlotNode } from "#/components/shared/building-map/build-map-graph";
import { DeviceNode } from "#/components/shared/building-map/device-node";
import { FloorNode } from "#/components/shared/building-map/floor-node";
import { DeviceFitContext, MapActionsContext } from "#/components/shared/building-map/map-actions";
import type { MapActions } from "#/components/shared/building-map/map-actions";
import { SlotNode as SlotNodeView } from "#/components/shared/building-map/slot-node";
import { StubNode } from "#/components/shared/building-map/stub-node";
import { TrafficEdge } from "#/components/shared/building-map/traffic-edge";
import { useTheme } from "#/hooks/use-theme";
import type { DeviceSide } from "#/lib/network-constants";
import type { MapSnapshot, SavePositionsInput } from "#/orpc/map/contract";
import { m } from "#/paraglide/messages";

/*===== Building Map =====*/

const NODE_TYPES = { floor: FloorNode, device: DeviceNode, stub: StubNode, slot: SlotNodeView };
const SLOT_NODE_ID = "drop-slot";
/** How long the others take to slide out of the way, and the dropped device into its gap (`.map-reflowing`). */
const REFLOW_MS = 180;
const EDGE_TYPES = { traffic: TrafficEdge };
const FIT_VIEW = { padding: 0.05 };
const SNAP_GRID: [number, number] = [MAP_GRID, MAP_GRID];

/** Where an admin left the floors and devices, in the shape `map.savePositions` takes. */
export type MapLayout = Omit<SavePositionsInput, "buildingId">;

/*------ Placements ------*/
/**
 * Where arrange mode put a device, ahead of saving: its floor (null: on the canvas, off the floors), its column, and
 * its position relative to the floor (null: laid out on it). No floor and no position takes it off the map.
 */
export type Placement = { areaId: number | null; side: DeviceSide | null; position: { x: number; y: number } | null };
export type Placements = ReadonlyMap<number, Placement>;

/** What a row of the devices panel carries when dragged onto the canvas: the device's id. */
export const DEVICE_DRAG_TYPE = "application/x-net-monitor-device";

const NO_PLACEMENTS: Placements = new Map();

/**
 * One device being dragged in arrange mode, and where it would land if dropped now. `others` are every floor device's
 * place as drawn when the drag started, so the floors keep that order while the gap moves (see `placeMoved`); `key`
 * names the gap, so the map is laid out again only when the pointer crosses into another one.
 */
type DragPreview = {
  deviceId: number;
  placement: Placement;
  key: string;
  others: ReadonlyMap<number, Placement & { height: number }>;
};

/** An area's box as arrange mode left it: moved, or made wider or narrower. */
type AreaBox = { x: number; y: number; width: number; height: number };

const NO_AREA_BOXES: ReadonlyMap<number, AreaBox> = new Map();

export type BuildingMapProps = Omit<MapActions, "onResizeArea"> & {
  snapshot: MapSnapshot;
  filters: MapFilters;
  /** In edit mode, called with the whole layout after every move or resize. */
  onLayoutChange?: (layout: MapLayout) => void;
  /** In edit mode, the devices moved to another floor, dropped from the panel or taken off the map. */
  placements?: Placements;
  /** In edit mode, a device was dropped from the panel or dragged on the canvas: where it is now. */
  onPlace?: (deviceId: number, placement: Placement) => void;
  /**
   * In edit mode, a device of another building (or of none) was dropped from the panel: it moves to this one, and
   * `onPlace` has its place. Without it, such a drop is refused.
   */
  onBringHere?: (deviceId: number, placement: Placement) => void;
  /** No zoom buttons, no panning by hand: a wall screen (`/tv`). */
  kiosk?: boolean;
};

/**
 * One building's React Flow canvas (PLAN.md 3.7). Browser only: render it inside `ClientOnly`, since React Flow
 * measures its nodes in the DOM. The canvas is left to right in every language, like the diagram it follows.
 *
 * The graph decides where everything is drawn, in edit mode too: a dropped device snaps into its floor's column, and a
 * floor that grows pushes the ones below it down. So arrange mode keeps what the admin did (`placements` for devices,
 * the moved and resized areas here) and lays the map out again from it, until they save or cancel.
 */
export function BuildingMap(props: BuildingMapProps) {
  return (
    <ReactFlowProvider>
      <BuildingMapCanvas {...props} />
    </ReactFlowProvider>
  );
}

/**
 * The canvas without its own `ReactFlowProvider`: for a page that puts one around the canvas and the things beside it
 * that move its view (the devices panel, through `useShowDevice`).
 */
export function BuildingMapCanvas({
  snapshot,
  filters,
  editing,
  onOpenDevice,
  onOpenBuilding,
  onOpenLink,
  onEditArea,
  onDrawLink,
  deviceMenu,
  onLayoutChange,
  placements = NO_PLACEMENTS,
  onPlace,
  onBringHere,
  kiosk = false,
}: BuildingMapProps) {
  const { theme } = useTheme();
  const { screenToFlowPosition, getNodes, getInternalNode, fitView } = useReactFlow<MapNode>();

  /*------ Device Widths ------*/
  // Boxes too narrow for a name or address report the width they need (`DeviceNode`); they only grow.
  const [widths, setWidths] = useState<DeviceWidths>(() => new Map());
  const fitDevice = useCallback(
    (deviceId: number, width: number) =>
      setWidths((current) => ((current.get(deviceId) ?? 0) >= width ? current : new Map(current).set(deviceId, width))),
    [],
  );

  /*------ Moved Areas ------*/
  // Each round of arranging starts from the saved boxes: a cancelled round's moves are forgotten.
  const [areaBoxes, setAreaBoxes] = useState(NO_AREA_BOXES);
  const [areaBoxesEditing, setAreaBoxesEditing] = useState(editing);
  if (areaBoxesEditing !== editing) {
    setAreaBoxesEditing(editing);
    setAreaBoxes(NO_AREA_BOXES);
  }
  // Every area is kept where it is drawn, not only the moved one: the floors are ordered by where they are, and saved
  // boxes from before the floors fitted their devices would sort them differently from what the admin sees.
  const moveArea = useCallback(
    (areaId: number, box: AreaBox) => {
      const boxes = new Map<number, AreaBox>();
      for (const node of getNodes()) {
        if (node.type !== "floor") continue;
        const width = node.width ?? node.measured?.width ?? 0;
        const height = node.height ?? node.measured?.height ?? 0;
        boxes.set(node.data.areaId, { ...node.position, width, height });
      }
      boxes.set(areaId, box);
      setAreaBoxes(new Map([...boxes].map(([id, { x, y, width, height }]) => [id, rounded({ x, y, width, height })])));
    },
    [getNodes],
  );

  /*------ Drag Preview ------*/
  const [preview, setPreview] = useState<DragPreview | null>(null);
  const dragStart = useRef<DragPreview["others"] | null>(null);
  // Turned on while the others make room, and for a moment after the drop so the device glides into its gap.
  const [reflowing, setReflowing] = useState(false);
  const settleTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(settleTimer.current), []);

  /*------ Graph ------*/
  // Arranging shows everything as it is: every access point, nothing faded, and the devices and areas moved since the
  // last save. While a device is dragged it is laid out where it would land, so the others open a gap for it.
  const arranged = useMemo(() => {
    if (!editing) return snapshot;
    const placed = preview ? withPreview({ placements, preview }) : placements;
    return applyPlacements({ snapshot, placements: placed, areaBoxes });
  }, [snapshot, placements, preview, areaBoxes, editing]);
  const graph = useMemo(
    () =>
      buildMapGraph({
        snapshot: arranged,
        filters: { aps: editing || filters.aps, problems: !editing && filters.problems },
        widths,
      }),
    [arranged, editing, filters.aps, filters.problems, widths],
  );
  const [nodes, setNodes, onNodesChange] = useNodesState<MapNode>(graph.nodes);

  /*------ New Snapshots ------*/
  // The dragged device's laid-out place is its gap: the dashed slot is drawn there, under the device the pointer holds.
  const shownNodes = useMemo(() => {
    const landing = preview && graph.nodes.find((node) => node.id === deviceNodeId(preview.deviceId));
    const floor = landing && graph.nodes.find((node) => node.id === landing.parentId);
    if (!landing || floor?.type !== "floor" || floor.data.kind !== "floor") return graph.nodes;
    const slot: SlotNode = {
      id: SLOT_NODE_ID,
      type: "slot",
      parentId: landing.parentId,
      position: landing.position,
      width: landing.width,
      height: landing.height,
      data: {},
      draggable: false,
      selectable: false,
      focusable: false,
    };
    return [...graph.nodes, slot];
  }, [graph, preview]);
  useEffect(() => {
    setNodes((current) => mergeNodes({ next: shownNodes, current }));
  }, [shownNodes, setNodes]);

  /*------ Layout Out ------*/
  useEffect(() => {
    if (editing && onLayoutChange) onLayoutChange(layoutOf({ nodes, placements }));
  }, [editing, nodes, placements, onLayoutChange]);

  /*------ Placing ------*/
  // A device belongs to the floor its centre is on, so dragging one across a floor's edge moves it to that floor, and
  // its column follows the half it is in. The floors are top-level nodes: their positions are already absolute.
  const placementAt = useCallback(
    (topLeft: { x: number; y: number }, size: { width: number; height: number }): Placement => {
      const center = { x: topLeft.x + size.width / 2, y: topLeft.y + size.height / 2 };
      const floor = getNodes()
        .filter((node) => node.type === "floor")
        .findLast((node) => {
          const width = node.width ?? node.measured?.width ?? 0;
          const height = node.height ?? node.measured?.height ?? 0;
          const { x, y } = node.position;
          return center.x >= x && center.x <= x + width && center.y >= y && center.y <= y + height;
        });
      if (!floor) return { areaId: null, side: null, position: rounded(topLeft) };
      const width = floor.width ?? floor.measured?.width ?? 0;
      return {
        areaId: areaIdOf(floor.id),
        side: center.x - floor.position.x < width / 2 ? "south" : "north",
        position: rounded({ x: topLeft.x - floor.position.x, y: topLeft.y - floor.position.y }),
      };
    },
    [getNodes],
  );

  /**
   * Places the moved devices. On a floor, where a device is drawn in its column is its place in line, so the other
   * devices on the floors they land on are placed where they are drawn now: a saved position from before the floors
   * stacked (or none) would otherwise sort them differently from what the admin sees and dropped between.
   */
  const placeMoved = (moved: [number, Placement][]) => {
    if (!onPlace) return;
    const movedIds = new Set(moved.map(([id]) => id));
    const floors = new Map(
      getNodes()
        .filter((node) => node.type === "floor" && node.data.kind === "floor")
        .map((node) => [node.id, node.width ?? node.measured?.width ?? 0]),
    );
    const landedOn = new Set(moved.map(([, placement]) => placement.areaId));
    for (const node of getNodes()) {
      if (node.type !== "device" || movedIds.has(node.data.device.id) || node.parentId === undefined) continue;
      const floorWidth = floors.get(node.parentId);
      const areaId = areaIdOf(node.parentId);
      if (floorWidth === undefined || !landedOn.has(areaId)) continue;
      const width = node.width ?? node.measured?.width ?? 0;
      const half = node.position.x + width / 2 < floorWidth / 2 ? "south" : "north";
      onPlace(node.data.device.id, { areaId, side: node.data.device.side ?? half, position: rounded(node.position) });
    }
    for (const [id, placement] of moved) onPlace(id, placement);
  };

  const onDragOver = (event: DragEvent) => {
    if (!editing || !event.dataTransfer.types.includes(DEVICE_DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  };
  const onDrop = (event: DragEvent) => {
    const id = Number(event.dataTransfer.getData(DEVICE_DRAG_TYPE));
    if (!editing || !onPlace || !Number.isInteger(id) || id <= 0) return;
    const device = arranged.devices.find((entry) => entry.id === id && entry.buildingId === arranged.building.id);
    // Another building's device (or one in none) comes here first; until the snapshot has it, it has a switch's size.
    if (!device && !onBringHere) return;
    event.preventDefault();
    // The box lands centred under the pointer, on the grid like a dragged one.
    const size = device ? deviceSize(device, widths) : SWITCH_SIZE;
    const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const topLeft = snapToMapGrid({ x: point.x - size.width / 2, y: point.y - size.height / 2 });
    const placement = placementAt(topLeft, size);
    placeMoved([[id, placement]]);
    if (!device) onBringHere?.(id, placement);
  };

  /*------ Drawing a Link ------*/
  // From an other device's handle to a switch or a hub. The pointer is let go over the box, not over a handle (a box
  // has one per link), so the box under it is the far end.
  const onConnectEnd: OnConnectEnd = (event, connection) => {
    if (!onDrawLink || !connection.fromNode) return;
    const point = "changedTouches" in event ? event.changedTouches[0] : event;
    if (!point) return;
    const fromId = connection.fromNode.id;
    const drawn = getNodes();
    const from = drawn.find((node) => node.id === fromId);
    const toId = document
      .elementsFromPoint(point.clientX, point.clientY)
      .map((element) => element.closest<HTMLElement>(".react-flow__node")?.dataset.id)
      .find((id) => id !== undefined && id !== fromId);
    const to = drawn.find((node) => node.id === toId);
    if (from?.type !== "device" || to?.type !== "device" || !canTakeLink(to.data.device)) return;
    onDrawLink(from.data.device.id, to.data.device.id);
  };

  /*------ Dragging One Device ------*/
  // Where every floor device is drawn as the drag starts: the order the gap moves through.
  const onNodeDragStart = (_event: unknown, node: MapNode, dragged: MapNode[]) => {
    if (node.type !== "device" || dragged.length !== 1) return;
    const floorWidths = new Map(
      getNodes()
        .filter((entry) => entry.type === "floor" && entry.data.kind === "floor")
        .map((entry) => [entry.id, entry.width ?? entry.measured?.width ?? 0]),
    );
    const others = new Map<number, Placement & { height: number }>();
    for (const entry of getNodes()) {
      if (entry.type !== "device" || entry.id === node.id || entry.parentId === undefined) continue;
      const floorWidth = floorWidths.get(entry.parentId);
      if (floorWidth === undefined) continue;
      const width = entry.width ?? entry.measured?.width ?? 0;
      const half = entry.position.x + width / 2 < floorWidth / 2 ? "south" : "north";
      others.set(entry.data.device.id, {
        areaId: areaIdOf(entry.parentId),
        side: entry.data.device.side ?? half,
        position: entry.position,
        height: entry.height ?? entry.measured?.height ?? 0,
      });
    }
    dragStart.current = others;
  };

  // The gap follows the pointer: on a floor it opens before the first device (as drawn at the start) whose middle is
  // below the dragged one's middle; anywhere else the device simply leaves its column.
  const onNodeDrag = (_event: unknown, node: MapNode) => {
    const others = dragStart.current;
    const internal = getInternalNode(node.id);
    if (!others || node.type !== "device" || !internal) return;
    const size = { width: node.width ?? node.measured?.width ?? 0, height: node.height ?? node.measured?.height ?? 0 };
    const target = placementAt(internal.internals.positionAbsolute, size);
    const onFloor = getNodes().some(
      (entry) => entry.type === "floor" && entry.data.kind === "floor" && entry.data.areaId === target.areaId,
    );
    let placement = target;
    let key = `${target.areaId}|free`;
    if (onFloor && target.position) {
      const middle = target.position.y + size.height / 2;
      const column = [...others.values()]
        .filter((other) => other.areaId === target.areaId && other.side === target.side)
        .map((other) => other.position!.y)
        .toSorted((a, b) => a - b);
      const before = [...others.values()].filter(
        (other) =>
          other.areaId === target.areaId && other.side === target.side && other.position!.y + other.height / 2 < middle,
      ).length;
      key = `${target.areaId}|${target.side}|${before}`;
      // Half a unit after the device above the gap (or before the first): the column sorts by height.
      const y = before === 0 ? (column[0] ?? 0) - 0.5 : column[before - 1] + 0.5;
      placement = { ...target, position: { x: target.position.x, y } };
    }
    if (preview?.key === key && preview.deviceId === node.data.device.id) return;
    window.clearTimeout(settleTimer.current);
    setReflowing(true);
    setPreview({ deviceId: node.data.device.id, placement, key, others });
  };

  const onNodeDragStop = (_event: unknown, _node: MapNode, dragged: MapNode[]) => {
    const active = preview;
    dragStart.current = null;
    setPreview(null);
    settleTimer.current = window.setTimeout(() => setReflowing(false), REFLOW_MS);
    // Dropped over a gap: it takes the gap's place exactly, so the order is the one the admin saw.
    const slot = active && getNodes().find((node) => node.id === SLOT_NODE_ID);
    if (active && slot) {
      placeMoved([[active.deviceId, { ...active.placement, position: rounded(slot.position) }]]);
      return;
    }
    const moved: [number, Placement][] = [];
    for (const node of dragged) {
      const size = {
        width: node.width ?? node.measured?.width ?? 0,
        height: node.height ?? node.measured?.height ?? 0,
      };
      if (node.type === "floor") moveArea(node.data.areaId, { ...node.position, ...size });
      if (node.type !== "device") continue;
      const internal = getInternalNode(node.id);
      if (internal) moved.push([node.data.device.id, placementAt(internal.internals.positionAbsolute, size)]);
    }
    if (moved.length > 0) placeMoved(moved);
  };

  /*------ Wall Screen ------*/
  // Nobody zooms a wall screen: it fits the map again whenever the window changes size.
  useEffect(() => {
    if (!kiosk) return;
    const refit = () => void fitView(FIT_VIEW);
    window.addEventListener("resize", refit);
    return () => window.removeEventListener("resize", refit);
  }, [kiosk, fitView]);

  const actions = useMemo(
    () => ({
      editing,
      onOpenDevice,
      onOpenBuilding,
      onOpenLink,
      onEditArea,
      onDrawLink,
      deviceMenu,
      onResizeArea: moveArea,
    }),
    [editing, onOpenDevice, onOpenBuilding, onOpenLink, onEditArea, onDrawLink, deviceMenu, moveArea],
  );

  return (
    <MapActionsContext value={actions}>
      <DeviceFitContext value={fitDevice}>
        <div dir="ltr" className="size-full">
          <ReactFlow
            className={reflowing ? "map-reflowing" : undefined}
            nodes={nodes}
            edges={graph.edges}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            onNodesChange={onNodesChange}
            onNodeDragStart={editing ? onNodeDragStart : undefined}
            onNodeDrag={editing ? onNodeDrag : undefined}
            onNodeDragStop={editing ? onNodeDragStop : undefined}
            onDragOver={onDragOver}
            onDrop={onDrop}
            onConnectEnd={editing ? onConnectEnd : undefined}
            colorMode={theme ?? "light"}
            connectionMode={ConnectionMode.Loose}
            // Only other devices' link handles connect (`DeviceNode`); the port tags never do.
            nodesConnectable={editing && onDrawLink !== undefined}
            nodesDraggable={editing}
            // Dragged and resized boxes move a grid cell at a time, so what the admin places lines up.
            snapToGrid={editing}
            snapGrid={SNAP_GRID}
            elementsSelectable={editing}
            // The nodes hold their own buttons; a second tab stop on each wrapper would only repeat them.
            nodesFocusable={false}
            edgesFocusable={false}
            panOnDrag={!kiosk}
            zoomOnScroll={!kiosk}
            fitView
            fitViewOptions={FIT_VIEW}
            minZoom={0.1}
            maxZoom={2}
            ariaLabelConfig={{
              "controls.ariaLabel": m.map_controls(),
              "controls.zoomIn.ariaLabel": m.map_zoom_in(),
              "controls.zoomOut.ariaLabel": m.map_zoom_out(),
              "controls.fitView.ariaLabel": m.map_fit_view(),
            }}
          >
            <Background variant={BackgroundVariant.Lines} gap={MAP_GRID} />
            {!kiosk && <Controls showInteractive={false} />}
          </ReactFlow>
        </div>
      </DeviceFitContext>
    </MapActionsContext>
  );
}

/*===== Showing a Device =====*/
/**
 * Selects a device's node and brings it into view: the devices panel's way of pointing at a placed device. Call it
 * inside the `ReactFlowProvider` around `BuildingMapCanvas`.
 */
export function useShowDevice(): (deviceId: number) => void {
  const { fitView, setNodes } = useReactFlow<MapNode>();
  return useCallback(
    (deviceId: number) => {
      const id = deviceNodeId(deviceId);
      setNodes((nodes) =>
        nodes.map((node) => (node.selected === (node.id === id) ? node : { ...node, selected: !node.selected })),
      );
      void fitView({ nodes: [{ id }], duration: 400, maxZoom: 1.2 });
    },
    [fitView, setNodes],
  );
}

/*===== Helpers =====*/
/** The same numbers, rounded: canvas units are saved whole. */
const rounded = <T extends Record<string, number>>(values: T): T =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [key, Math.round(value)])) as T;
const areaIdOf = (nodeId: string) => Number(nodeId.slice("area-".length));

/** The placements with a drag in them: the floors as drawn when it started, and the dragged device in its gap. */
function withPreview({ placements, preview }: { placements: Placements; preview: DragPreview }): Placements {
  const placed = new Map(placements);
  for (const [id, { areaId, side, position }] of preview.others) placed.set(id, { areaId, side, position });
  return placed.set(preview.deviceId, preview.placement);
}

/** The snapshot with arrange mode's placements and moved areas in it: what the canvas draws until they are saved. */
function applyPlacements({
  snapshot,
  placements,
  areaBoxes,
}: {
  snapshot: MapSnapshot;
  placements: Placements;
  areaBoxes: ReadonlyMap<number, AreaBox>;
}): MapSnapshot {
  if (placements.size === 0 && areaBoxes.size === 0) return snapshot;
  return {
    ...snapshot,
    areas: snapshot.areas.map((area) => ({ ...area, box: areaBoxes.get(area.id) ?? area.box })),
    devices: snapshot.devices.map((device) => {
      const placement = placements.get(device.id);
      return placement ? { ...device, ...placement } : device;
    }),
  };
}

/**
 * The new nodes, keeping what React Flow measured on the old ones (so nothing flickers while it measures again) and
 * which are selected. Positions and sizes are the graph's: what arrange mode moved is in it already (`applyPlacements`).
 * A node being dragged stays under the pointer, on the floor it started on, even when the graph lays it out in its gap
 * on another floor or that floor moves: React Flow keeps dragging it relative to that floor.
 */
function mergeNodes({ next, current }: { next: MapNode[]; current: MapNode[] }): MapNode[] {
  const byId = new Map(current.map((node) => [node.id, node]));
  const nextById = new Map(next.map((node) => [node.id, node]));
  return next.map((node) => {
    const old = byId.get(node.id);
    if (!old) return node;
    const kept = { measured: old.measured, selected: old.selected };
    if (!old.dragging) return { ...node, ...kept } as MapNode;
    const from = old.parentId === undefined ? undefined : byId.get(old.parentId)?.position;
    const to = old.parentId === undefined ? undefined : nextById.get(old.parentId)?.position;
    const absolute = from ? { x: old.position.x + from.x, y: old.position.y + from.y } : old.position;
    const position = to ? { x: absolute.x - to.x, y: absolute.y - to.y } : absolute;
    return { ...node, ...kept, parentId: old.parentId, position, dragging: true } as MapNode;
  });
}

/**
 * Every floor's box and every drawn device's floor, column and position, as React Flow holds them now, and the devices
 * taken off the map. A device laid out on a floor without a column gets the half it was laid out in.
 */
function layoutOf({ nodes, placements }: { nodes: MapNode[]; placements: Placements }): MapLayout {
  const areas: MapLayout["areas"] = [];
  const devices: MapLayout["devices"] = [];
  const floorWidths = new Map<string, number>();
  for (const node of nodes) {
    if (node.type !== "floor") continue;
    const width = Math.round(node.width ?? node.measured?.width ?? 0);
    const height = Math.round(node.height ?? node.measured?.height ?? 0);
    floorWidths.set(node.id, width);
    areas.push({ id: areaIdOf(node.id), ...rounded(node.position), width, height });
  }
  for (const node of nodes) {
    if (node.type !== "device") continue;
    const { device } = node.data;
    const floorWidth = node.parentId === undefined ? undefined : floorWidths.get(node.parentId);
    const width = node.width ?? node.measured?.width ?? 0;
    const side =
      floorWidth === undefined
        ? device.side
        : (device.side ?? (node.position.x + width / 2 < floorWidth / 2 ? "south" : "north"));
    devices.push({
      id: device.id,
      areaId: node.parentId === undefined ? null : areaIdOf(node.parentId),
      side,
      ...rounded(node.position),
    });
  }
  const unplaced = [...placements]
    .filter(([, placement]) => placement.areaId === null && placement.position === null)
    .map(([id]) => id);
  return { areas, devices, unplaced };
}
