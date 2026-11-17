import { NodeResizeControl, NodeResizer, ResizeControlVariant } from "@xyflow/react";
import type { NodeProps, OnResizeEnd } from "@xyflow/react";
import { PencilIcon } from "lucide-react";

import type { FloorNode as FloorNodeType } from "#/components/shared/building-map/build-map-graph";
import { useMapActions } from "#/components/shared/building-map/map-actions";
import { cn } from "#/lib/utils";
import { m } from "#/paraglide/messages";

/*===== Floor Node =====*/
/**
 * A floor's box, with its name on the top edge like the diagram, and its south (left) and north (right) halves, the
 * columns its devices stack in. An "outside" area is a plain box. In edit mode it drags with everything on it and its
 * name opens its details; a floor resizes only sideways (its height follows its devices), an outside area from its
 * corners.
 */
export function FloorNode({ data }: NodeProps<FloorNodeType>) {
  const { editing, onEditArea, onResizeArea } = useMapActions();
  const isFloor = data.kind === "floor";
  const nameClasses = "rounded-sm border border-foreground/20 bg-card px-4 text-h4 text-foreground ltr:tracking-wide";
  const onResizeEnd: OnResizeEnd = (_event, { x, y, width, height }) =>
    onResizeArea?.(data.areaId, { x, y, width, height });

  return (
    <div className="map-floor relative size-full rounded-md border border-foreground/20 bg-card/70">
      {/*===== Resizing =====*/}
      {editing &&
        (isFloor ? (
          (["left", "right"] as const).map((position) => (
            <NodeResizeControl
              key={position}
              variant={ResizeControlVariant.Line}
              position={position}
              minWidth={300}
              color="var(--ring)"
              onResizeEnd={onResizeEnd}
            />
          ))
        ) : (
          <NodeResizer minWidth={300} minHeight={120} color="var(--ring)" onResizeEnd={onResizeEnd} />
        ))}
      {/*===== Name =====*/}
      <div className="absolute inset-x-0 top-0 flex -translate-y-1/2 justify-center">
        {editing && onEditArea ? (
          // `nodrag`: a press on the name opens the floor instead of starting a drag of it.
          <button
            type="button"
            className={cn(
              nameClasses,
              "nodrag flex items-center gap-2 outline-none hover:border-ring focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid",
            )}
            aria-label={m.floor_edit_label({ name: data.name })}
            onClick={() => onEditArea(data.areaId)}
          >
            {data.name}
            <PencilIcon aria-hidden className="size-4 text-muted-foreground" />
          </button>
        ) : (
          <span className={nameClasses}>{data.name}</span>
        )}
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
