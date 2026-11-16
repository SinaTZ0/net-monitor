import { Handle, Position } from "@xyflow/react";
import type { CSSProperties } from "react";

import type { Side } from "#/components/shared/building-map/build-map-graph";
import { cn } from "#/lib/utils";

/*===== Port Handle =====*/
/**
 * Where a link's line meets a node: a small tag with the port number on the node's edge, as on the diagram, or an
 * unmarked point when there is no number to show (an AP, a stub). Links are drawn, never connected by hand, so it
 * takes no connections.
 */
export function PortHandle({
  id,
  side,
  offset,
  label,
}: {
  id: string;
  side: Side;
  /** From the node's top; centred when left out. */
  offset?: number;
  label: string;
}) {
  return (
    <Handle
      id={id}
      type="source"
      position={side === "left" ? Position.Left : Position.Right}
      isConnectable={false}
      // The offset comes from the layout, so it is a custom property that `.map-port` reads (src/styles.css).
      style={offset === undefined ? undefined : ({ "--port-offset": `${offset}px` } as CSSProperties)}
      className={cn("map-port", label === "" && "map-port-bare")}
    >
      {label}
    </Handle>
  );
}
