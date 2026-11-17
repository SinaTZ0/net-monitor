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
import { useCallback, useEffect, useMemo, useState } from "react";
import type { DragEvent } from "react";

import { buildMapGraph, deviceNodeId, deviceSize } from "#/components/shared/building-map/build-map-graph";
import type { DeviceWidths, MapFilters, MapNode } from "#/components/shared/building-map/build-map-graph";
import { DeviceNode } from "#/components/shared/building-map/device-node";
import { FloorNode } from "#/components/shared/building-map/floor-node";
import { DeviceFitContext, MapActionsContext } from "#/components/shared/building-map/map-actions";
import type { MapActions } from "#/components/shared/building-map/map-actions";
import { StubNode } from "#/components/shared/building-map/stub-node";
import { TrafficEdge } from "#/components/shared/building-map/traffic-edge";
import { useTheme } from "#/hooks/use-theme";
import type { DeviceSide } from "#/lib/network-constants";
import type { MapSnapshot, SavePositionsInput } from "#/orpc/map/contract";
import { m } from "#/paraglide/messages";

/*===== Building Map =====*/

const NODE_TYPES = { floor: FloorNode, device: DeviceNode, stub: StubNode };
const EDGE_TYPES = { traffic: TrafficEdge };
const FIT_VIEW = { padding: 0.05 };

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

export type BuildingMapProps = MapActions & {
  snapshot: MapSnapshot;
  filters: MapFilters;
  /** In edit mode, called with the whole layout after every move or resize. */
  onLayoutChange?: (layout: MapLayout) => void;
  /** In edit mode, the devices moved to another floor, dropped from the panel or taken off the map. */
  placements?: Placements;
  /** In edit mode, a device was dropped from the panel or dragged on the canvas: where it is now. */
  onPlace?: (deviceId: number, placement: Placement) => void;
  /** No zoom buttons, no panning by hand: a wall screen (`/tv`). */
  kiosk?: boolean;
};

/**
 * One building's React Flow canvas (PLAN.md 3.7). Browser only: render it inside `ClientOnly`, since React Flow
 * measures its nodes in the DOM. The canvas is left to right in every language, like the diagram it follows.
 *
 * New snapshots (every refetch) update the nodes' states in place. Outside edit mode they also move nodes to the saved
 * positions; in edit mode the positions being arranged are kept until the admin saves or cancels.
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
  onLayoutChange,
  placements = NO_PLACEMENTS,
  onPlace,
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

  /*------ Graph ------*/
  // Arranging shows everything as it is: every access point, nothing faded, and the devices placed since the last save.
  const arranged = useMemo(
    () => (editing && placements.size > 0 ? applyPlacements({ snapshot, placements }) : snapshot),
    [snapshot, placements, editing],
  );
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
  useEffect(() => {
    setNodes((current) => mergeNodes({ next: graph.nodes, current, keepPositions: editing }));
  }, [graph, editing, setNodes]);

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

  const onDragOver = (event: DragEvent) => {
    if (!editing || !event.dataTransfer.types.includes(DEVICE_DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  };
  const onDrop = (event: DragEvent) => {
    const id = Number(event.dataTransfer.getData(DEVICE_DRAG_TYPE));
    const device = arranged.devices.find((entry) => entry.id === id && entry.buildingId === arranged.building.id);
    if (!editing || !onPlace || !device) return;
    event.preventDefault();
    // The box lands centred under the pointer.
    const size = deviceSize(device, widths);
    const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
    onPlace(id, placementAt({ x: point.x - size.width / 2, y: point.y - size.height / 2 }, size));
  };
  const onNodeDragStop = (_event: unknown, _node: MapNode, dragged: MapNode[]) => {
    if (!onPlace) return;
    for (const node of dragged) {
      if (node.type !== "device") continue;
      const internal = getInternalNode(node.id);
      if (!internal) continue;
      const size = {
        width: node.width ?? node.measured?.width ?? 0,
        height: node.height ?? node.measured?.height ?? 0,
      };
      onPlace(node.data.device.id, placementAt(internal.internals.positionAbsolute, size));
    }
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
    () => ({ editing, onOpenDevice, onOpenBuilding, onOpenLink, onEditArea }),
    [editing, onOpenDevice, onOpenBuilding, onOpenLink, onEditArea],
  );

  return (
    <MapActionsContext value={actions}>
      <DeviceFitContext value={fitDevice}>
        <div dir="ltr" className="size-full">
          <ReactFlow
            nodes={nodes}
            edges={graph.edges}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            onNodesChange={onNodesChange}
            onNodeDragStop={editing ? onNodeDragStop : undefined}
            onDragOver={onDragOver}
            onDrop={onDrop}
            colorMode={theme ?? "light"}
            connectionMode={ConnectionMode.Loose}
            nodesConnectable={false}
            nodesDraggable={editing}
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
            <Background variant={BackgroundVariant.Lines} gap={24} />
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
const rounded = ({ x, y }: { x: number; y: number }) => ({ x: Math.round(x), y: Math.round(y) });
const areaIdOf = (nodeId: string) => Number(nodeId.slice("area-".length));

/** The snapshot with arrange mode's placements in it: what the canvas draws until they are saved. */
function applyPlacements({ snapshot, placements }: { snapshot: MapSnapshot; placements: Placements }): MapSnapshot {
  return {
    ...snapshot,
    devices: snapshot.devices.map((device) => {
      const placement = placements.get(device.id);
      return placement ? { ...device, ...placement } : device;
    }),
  };
}

/**
 * The new nodes, keeping what React Flow measured on the old ones (so nothing flickers while it measures again) and
 * which are selected, and in edit mode where the floors and devices were dragged to. A device that moved to another
 * floor takes its new position: the old one was relative to the old floor. Stubs always follow the new graph: they hang
 * off their device, so they move with it anyway.
 */
function mergeNodes({
  next,
  current,
  keepPositions,
}: {
  next: MapNode[];
  current: MapNode[];
  keepPositions: boolean;
}): MapNode[] {
  const byId = new Map(current.map((node) => [node.id, node]));
  return next.map((node) => {
    const old = byId.get(node.id);
    if (!old) return node;
    const kept =
      keepPositions && node.type !== "stub" && old.parentId === node.parentId
        ? { position: old.position, width: old.width, height: old.height }
        : {};
    return { ...node, measured: old.measured, selected: old.selected, ...kept } as MapNode;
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
