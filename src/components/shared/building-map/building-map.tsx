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
import { useEffect, useMemo } from "react";

import { buildMapGraph } from "#/components/shared/building-map/build-map-graph";
import type { MapFilters, MapNode } from "#/components/shared/building-map/build-map-graph";
import { DeviceNode } from "#/components/shared/building-map/device-node";
import { FloorNode } from "#/components/shared/building-map/floor-node";
import { MapActionsContext } from "#/components/shared/building-map/map-actions";
import type { MapActions } from "#/components/shared/building-map/map-actions";
import { StubNode } from "#/components/shared/building-map/stub-node";
import { TrafficEdge } from "#/components/shared/building-map/traffic-edge";
import { useTheme } from "#/hooks/use-theme";
import type { MapSnapshot, SavePositionsInput } from "#/orpc/map/contract";
import { m } from "#/paraglide/messages";

/*===== Building Map =====*/

const NODE_TYPES = { floor: FloorNode, device: DeviceNode, stub: StubNode };
const EDGE_TYPES = { traffic: TrafficEdge };
const FIT_VIEW = { padding: 0.05 };

/** Where an admin left the floors and devices, in the shape `map.savePositions` takes. */
export type MapLayout = Omit<SavePositionsInput, "buildingId">;

export type BuildingMapProps = MapActions & {
  snapshot: MapSnapshot;
  filters: MapFilters;
  /** In edit mode, called with the whole layout after every move or resize. */
  onLayoutChange?: (layout: MapLayout) => void;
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
      <Canvas {...props} />
    </ReactFlowProvider>
  );
}

function Canvas({
  snapshot,
  filters,
  editing,
  onOpenDevice,
  onOpenBuilding,
  onOpenLink,
  onLayoutChange,
  kiosk = false,
}: BuildingMapProps) {
  const { theme } = useTheme();
  const graph = useMemo(
    () => buildMapGraph({ snapshot, filters: { aps: filters.aps, problems: filters.problems } }),
    [snapshot, filters.aps, filters.problems],
  );
  const [nodes, setNodes, onNodesChange] = useNodesState<MapNode>(graph.nodes);

  /*------ New Snapshots ------*/
  useEffect(() => {
    setNodes((current) => mergeNodes({ next: graph.nodes, current, keepPositions: editing }));
  }, [graph, editing, setNodes]);

  /*------ Layout Out ------*/
  useEffect(() => {
    if (editing && onLayoutChange) onLayoutChange(layoutOf(nodes));
  }, [editing, nodes, onLayoutChange]);

  /*------ Wall Screen ------*/
  // Nobody zooms a wall screen: it fits the map again whenever the window changes size.
  const { fitView } = useReactFlow();
  useEffect(() => {
    if (!kiosk) return;
    const refit = () => void fitView(FIT_VIEW);
    window.addEventListener("resize", refit);
    return () => window.removeEventListener("resize", refit);
  }, [kiosk, fitView]);

  const actions = useMemo(
    () => ({ editing, onOpenDevice, onOpenBuilding, onOpenLink }),
    [editing, onOpenDevice, onOpenBuilding, onOpenLink],
  );

  return (
    <MapActionsContext value={actions}>
      <div dir="ltr" className="size-full">
        <ReactFlow
          nodes={nodes}
          edges={graph.edges}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          onNodesChange={onNodesChange}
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
          <Background variant={BackgroundVariant.Dots} gap={24} />
          {!kiosk && <Controls showInteractive={false} />}
        </ReactFlow>
      </div>
    </MapActionsContext>
  );
}

/*===== Helpers =====*/
/**
 * The new nodes, keeping what React Flow measured on the old ones (so nothing flickers while it measures again), and in
 * edit mode where the floors and devices were dragged to. Stubs always follow the new graph: they hang off their
 * device, so they move with it anyway.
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
      keepPositions && node.type !== "stub" ? { position: old.position, width: old.width, height: old.height } : {};
    return { ...node, measured: old.measured, ...kept } as MapNode;
  });
}

/** Every floor's box and every device's position, as React Flow holds them now. */
function layoutOf(nodes: MapNode[]): MapLayout {
  const areas: MapLayout["areas"] = [];
  const devices: MapLayout["devices"] = [];
  for (const node of nodes) {
    const x = Math.round(node.position.x);
    const y = Math.round(node.position.y);
    if (node.type === "floor") {
      const width = Math.round(node.width ?? node.measured?.width ?? 0);
      const height = Math.round(node.height ?? node.measured?.height ?? 0);
      areas.push({ id: Number(node.id.slice("area-".length)), x, y, width, height });
    } else if (node.type === "device") {
      devices.push({ id: node.data.device.id, x, y });
    }
  }
  return { areas, devices };
}
