import { useQuery } from "@tanstack/react-query";
import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath } from "@xyflow/react";
import type { EdgeProps } from "@xyflow/react";
import { useState } from "react";
import type { CSSProperties } from "react";

import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/primitive/tooltip/tooltip";
import type { TrafficEdge as TrafficEdgeType } from "#/components/shared/building-map/build-map-graph";
import { useMapActions } from "#/components/shared/building-map/map-actions";
import { TrafficSparkline } from "#/components/shared/traffic-chart/traffic-chart";
import { formatNumber } from "#/lib/locale";
import { formatBitRate, formatBitRateShort, utilisation } from "#/lib/traffic";
import { orpc } from "#/orpc/client";
import { m } from "#/paraglide/messages";

/*===== Traffic Edge =====*/
// A link on the map (PLAN.md 3.7): a smoothstep line as wide as its traffic (log scale) and coloured by how full it is
// (classes set by `buildMapGraph`), with `↓down ↑up` at its middle. The label is a button that opens the link's chart,
// and on hover shows the last hour as a sparkline.

/** Corner radius and how far a line runs straight out of its port before it turns. */
export const EDGE_PATH = { borderRadius: 8, offset: 18 };

const SPARKLINE_STALE_MS = 30_000;

export function TrafficEdge({
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  style,
}: EdgeProps<TrafficEdgeType>) {
  const [path, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    ...EDGE_PATH,
  });
  const traffic = data?.problem ? null : (data?.link.traffic ?? null);
  const at = data?.labelAt;
  const label = at
    ? at.end === "source"
      ? { x: sourceX + at.dx, y: sourceY + at.dy }
      : { x: targetX + at.dx, y: targetY + at.dy }
    : { x: labelX, y: labelY };

  return (
    <>
      <BaseEdge path={path} style={style} />
      {traffic && data && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan map-edge-label pointer-events-auto absolute"
            style={{ "--label-x": `${label.x}px`, "--label-y": `${label.y}px` } as CSSProperties}
          >
            <TrafficLabel linkId={data.link.id} name={data.name} traffic={traffic} />
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

/*===== Label =====*/
type LabelProps = {
  linkId: number;
  /** `s_413 Gi0/23 – core Gi1/0/19`, for screen readers and the tooltip. */
  name: string;
  traffic: { downBps: number; upBps: number; speedMbps: number | null };
};

function TrafficLabel({ linkId, name, traffic }: LabelProps) {
  const { editing, onOpenLink } = useMapActions();
  const [hovered, setHovered] = useState(false);
  const text = `↓${formatBitRateShort(traffic.downBps)} ↑${formatBitRateShort(traffic.upBps)}`;
  const className =
    "rounded-sm border bg-background/90 px-1 font-mono text-map-label whitespace-nowrap text-foreground tabular-nums";

  // The wall screen and edit mode: the numbers alone.
  if (!onOpenLink || editing) {
    return (
      <span aria-hidden className={className}>
        {text}
      </span>
    );
  }

  return (
    <Tooltip onOpenChange={setHovered}>
      <TooltipTrigger
        render={
          <button
            type="button"
            className={`${className} cursor-pointer outline-none hover:border-ring focus-visible:outline-2 focus-visible:outline-ring`}
            aria-label={m.map_link_open({
              name,
              down: formatBitRate(traffic.downBps),
              up: formatBitRate(traffic.upBps),
            })}
            onClick={() => onOpenLink(linkId)}
          />
        }
      >
        {text}
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-none flex-col items-start">
        <LinkTooltip linkId={linkId} name={name} traffic={traffic} enabled={hovered} />
      </TooltipContent>
    </Tooltip>
  );
}

/** The link's name, its rates and how full it is, and the last hour's shape (fetched only once hovered). */
export function LinkTooltip({ linkId, name, traffic, enabled }: LabelProps & { enabled: boolean }) {
  const { data } = useQuery(
    orpc.traffic.link.queryOptions({ input: { linkId, range: "1h" }, enabled, staleTime: SPARKLINE_STALE_MS }),
  );
  const share = utilisation({ bps: Math.max(traffic.downBps, traffic.upBps), speedMbps: traffic.speedMbps });

  return (
    <div className="flex flex-col gap-1 py-0.5">
      <span dir="ltr" className="font-medium">
        {name}
      </span>
      <span>
        {m.map_link_rates({ down: formatBitRate(traffic.downBps), up: formatBitRate(traffic.upBps) })}
        {share !== null && ` · ${m.map_link_utilisation({ percent: formatNumber(share, { style: "percent" }) })}`}
      </span>
      {data && data.points.length > 1 && (
        <TrafficSparkline
          series={[
            { key: "down", color: "var(--chart-series-1)", values: data.points.map((point) => point.down) },
            { key: "up", color: "var(--chart-series-2)", values: data.points.map((point) => point.up) },
          ]}
        />
      )}
      <span className="opacity-80">{m.map_link_click_hint()}</span>
    </div>
  );
}
