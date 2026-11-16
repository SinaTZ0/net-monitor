import { NodeResizer } from "@xyflow/react";
import type { NodeProps } from "@xyflow/react";

import type { FloorNode as FloorNodeType } from "#/components/shared/building-map/build-map-graph";
import { useMapActions } from "#/components/shared/building-map/map-actions";
import { m } from "#/paraglide/messages";

/*===== Floor Node =====*/
/**
 * A floor's box, with its name on the top edge like the diagram, and its south (left) and north (right) halves. An
 * "outside" area is a plain box. In edit mode it drags with everything on it, and resizes from its corners.
 */
export function FloorNode({ data }: NodeProps<FloorNodeType>) {
  const { editing } = useMapActions();
  const isFloor = data.kind === "floor";

  return (
    <div className="map-floor relative size-full rounded-md border border-foreground/20 bg-card/70">
      <NodeResizer isVisible={editing} minWidth={300} minHeight={120} color="var(--ring)" />
      {/*===== Name =====*/}
      <div className="absolute inset-x-0 top-0 flex -translate-y-1/2 justify-center">
        <span className="rounded-sm border border-foreground/20 bg-card px-4 text-h4 text-foreground ltr:tracking-wide">
          {data.name}
        </span>
      </div>
      {/*===== Halves =====*/}
      {isFloor && (
        <>
          <div aria-hidden className="absolute inset-y-6 inset-s-1/2 border-s border-dashed border-foreground/20" />
          <span className="absolute inset-s-3 top-2 text-caption text-muted-foreground">{m.map_side_south()}</span>
          <span className="absolute inset-e-3 top-2 text-caption text-muted-foreground">{m.map_side_north()}</span>
        </>
      )}
    </div>
  );
}
