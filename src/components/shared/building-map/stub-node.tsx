import type { NodeProps } from "@xyflow/react";
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";

import type { StubNode as StubNodeType } from "#/components/shared/building-map/build-map-graph";
import { useMapActions } from "#/components/shared/building-map/map-actions";
import { PortHandle } from "#/components/shared/building-map/port-handle";
import { DEVICE_STATE_LOOK } from "#/components/shared/device-state/device-state";
import { cn } from "#/lib/utils";
import { m } from "#/paraglide/messages";

/*===== Stub Node =====*/
// A link end that isn't a node on this map (`build-map-graph.ts`): a core port tag like the diagram's yellow "core NN"
// boxes, a way to the other building's map, or a label for a box nobody monitors.

const BORDER = {
  up: "border-highlight",
  down: "border-destructive bg-destructive-surface",
  unreachable: "border-muted-foreground/60",
  degraded: "border-warning",
  unknown: "border-dashed border-muted-foreground/60",
};

export function StubNode({ data }: NodeProps<StubNodeType>) {
  const { editing, onOpenDevice, onOpenBuilding } = useMapActions();
  const handle = <PortHandle id={data.handle} side={data.side} label="" />;
  const base = cn(
    "flex size-full items-center justify-center gap-1 rounded-sm border-2 px-2 text-caption whitespace-nowrap shadow-sm transition-opacity",
    data.dimmed && "opacity-35",
  );
  const interactive = "outline-none hover:shadow-md focus-visible:outline-2 focus-visible:outline-ring";

  if (data.kind === "label") {
    return (
      <div className={cn(base, "border-muted-foreground/60 bg-card text-muted-foreground")} title={data.label}>
        <span className="truncate">{data.label}</span>
        {handle}
      </div>
    );
  }

  const state = DEVICE_STATE_LOOK[data.device.state].label();
  if (data.kind === "core") {
    return (
      <>
        <button
          type="button"
          disabled={editing}
          className={cn(base, interactive, "bg-highlight/15 text-foreground", BORDER[data.device.state])}
          aria-label={m.map_core_port_label({ name: data.device.name, port: data.port, state })}
          title={data.device.name}
          onClick={() => onOpenDevice(data.device.id)}
        >
          <span className="text-muted-foreground">{m.map_core_short()}</span>
          <span className="font-semibold tabular-nums">{data.port}</span>
        </button>
        {handle}
      </>
    );
  }

  // The arrow points away from the map, toward the other building.
  const Arrow = data.side === "left" ? ArrowRightIcon : ArrowLeftIcon;
  return (
    <>
      <button
        type="button"
        disabled={editing}
        className={cn(base, interactive, "bg-card text-foreground", BORDER[data.device.state])}
        aria-label={m.map_building_link_label({ building: data.buildingName, name: data.device.name, state })}
        title={`${data.buildingName} · ${data.device.name}`}
        onClick={() => onOpenBuilding(data.buildingId)}
      >
        {data.side === "right" && <Arrow className="size-3.5 shrink-0" />}
        <span className="truncate">{data.buildingName}</span>
        {data.side === "left" && <Arrow className="size-3.5 shrink-0" />}
      </button>
      {handle}
    </>
  );
}
