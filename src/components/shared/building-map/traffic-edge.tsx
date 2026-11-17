import { useQuery } from "@tanstack/react-query";
import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath } from "@xyflow/react";
import type { EdgeProps } from "@xyflow/react";
import { useState } from "react";
import type { CSSProperties } from "react";

import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/primitive/tooltip/tooltip";
import { hasTraffic } from "#/components/shared/building-map/build-map-graph";
import type { TrafficEdge as TrafficEdgeType } from "#/components/shared/building-map/build-map-graph";
import { useMapActions } from "#/components/shared/building-map/map-actions";
import { TrafficSparkline } from "#/components/shared/traffic-chart/traffic-chart";
import { formatDate, formatNumber } from "#/lib/locale";
import { formatBitRate, formatBitRateShort, utilisation, utilisationLevel } from "#/lib/traffic";
import type { UtilisationLevel } from "#/lib/traffic";
import { cn } from "#/lib/utils";
import { orpc } from "#/orpc/client";
import { m } from "#/paraglide/messages";

/*===== Traffic Edge =====*/
// A link on the map (PLAN.md 3.7): a smoothstep line as wide as its traffic (log scale) and coloured by how full it is
// (classes set by `buildMapGraph`), with `↓down │ ↑up` at its middle, or "down since 10:42" on a link that went down.
// The label is a button that opens the link's chart, and on hover shows the last hour as a sparkline.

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
  const traffic = data && hasTraffic(data.level) ? data.link.traffic : null;
  const downSince = data?.level === "down" ? data.link.downSince : null;
  const at = data?.labelAt;
  const label = at
    ? at.end === "source"
      ? { x: sourceX + at.dx, y: sourceY + at.dy }
      : { x: targetX + at.dx, y: targetY + at.dy }
    : { x: labelX, y: labelY };

  return (
    <>
      <BaseEdge path={path} style={style} />
      {data && (traffic || downSince) && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan map-edge-label pointer-events-auto absolute"
            style={{ "--label-x": `${label.x}px`, "--label-y": `${label.y}px` } as CSSProperties}
          >
            <LinkLabel linkId={data.link.id} name={data.name} traffic={traffic} downSince={downSince} />
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

/*===== Label =====*/
type Traffic = { downBps: number; upBps: number; speedMbps: number | null };

type LabelProps = {
  linkId: number;
  /** `s_413 Gi0/23 – core Gi1/0/19`, for screen readers and the tooltip. */
  name: string;
  /** Null on a link that is down, or whose state nothing says. */
  traffic: Traffic | null;
  /** Set on a link that went down: the label says since when instead of its rates. */
  downSince: Date | null;
};

function LinkLabel({ linkId, name, traffic, downSince }: LabelProps) {
  const { editing, onOpenLink } = useMapActions();
  const [hovered, setHovered] = useState(false);
  const text = downSince ? <DownSince since={downSince} /> : traffic && <TrafficRates traffic={traffic} />;
  const className =
    "inline-flex items-center rounded-sm border bg-background/90 px-1 font-mono text-map-label whitespace-nowrap text-foreground tabular-nums";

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
            className={`${className} cursor-pointer outline-none hover:border-ring focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid`}
            aria-label={
              downSince
                ? m.map_link_open_down({ name, time: downSinceTime(downSince) })
                : m.map_link_open({
                    name,
                    down: formatBitRate(traffic?.downBps ?? 0),
                    up: formatBitRate(traffic?.upBps ?? 0),
                  })
            }
            onClick={() => onOpenLink(linkId)}
          />
        }
      >
        {text}
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-none flex-col items-start">
        <LinkTooltip linkId={linkId} name={name} traffic={traffic} downSince={downSince} enabled={hovered} />
      </TooltipContent>
    </Tooltip>
  );
}

/*===== Rates =====*/
// A busy direction stands out on its own: a link full one way and idle the other is coloured by the full one, and the
// label shows which. Under half full a rate keeps the label's own colour, so only the ones worth a look are coloured.
const RATE_LOOK: Record<UtilisationLevel, string> = {
  low: "",
  medium: "font-semibold text-(--map-traffic-medium)",
  high: "font-semibold text-(--map-traffic-high)",
};

/** `↓8.1M │ ↑910k`, each rate amber or red by how full it makes the link. Lays out in its parent's flex row. */
export function TrafficRates({ traffic }: { traffic: Traffic }) {
  return (
    <>
      <Rate arrow="↓" bps={traffic.downBps} speedMbps={traffic.speedMbps} />
      <span aria-hidden className="mx-1 w-px self-stretch bg-border" />
      <Rate arrow="↑" bps={traffic.upBps} speedMbps={traffic.speedMbps} />
    </>
  );
}

function Rate({ arrow, bps, speedMbps }: { arrow: string; bps: number; speedMbps: number | null }) {
  const share = utilisation({ bps, speedMbps });
  return (
    <span className={cn(share !== null && RATE_LOOK[utilisationLevel(share)])}>
      {arrow}
      {formatBitRateShort(bps)}
    </span>
  );
}

/*===== Down =====*/
/** The time a link went down: the clock alone today, with the day before that. */
function downSinceTime(since: Date): string {
  const today = formatDate(since, { dateStyle: "short" }) === formatDate(Date.now(), { dateStyle: "short" });
  return formatDate(
    since,
    today
      ? { hour: "2-digit", minute: "2-digit" }
      : { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" },
  );
}

/** "Down since 10:42", in the down links' purple. */
export function DownSince({ since }: { since: Date }) {
  return (
    <span className="font-sans font-semibold text-(--map-link-down)">
      {m.map_link_down_since({ time: downSinceTime(since) })}
    </span>
  );
}

/*===== Tooltip =====*/
/** The link's name, its rates and how full it is, and the last hour's shape (fetched only once hovered). */
export function LinkTooltip({ linkId, name, traffic, downSince, enabled }: LabelProps & { enabled: boolean }) {
  const { data } = useQuery(
    orpc.traffic.link.queryOptions({ input: { linkId, range: "1h" }, enabled, staleTime: SPARKLINE_STALE_MS }),
  );
  const share = traffic && utilisation({ bps: Math.max(traffic.downBps, traffic.upBps), speedMbps: traffic.speedMbps });

  return (
    <div className="flex flex-col gap-1 py-0.5">
      <span dir="ltr" className="font-medium">
        {name}
      </span>
      {/* Plain here: the tooltip's own colours, not the map's purple. */}
      {downSince ? (
        <span>{m.map_link_down_since({ time: downSinceTime(downSince) })}</span>
      ) : (
        traffic && (
          <span>
            {m.map_link_rates({ down: formatBitRate(traffic.downBps), up: formatBitRate(traffic.upBps) })}
            {share != null && ` · ${m.map_link_utilisation({ percent: formatNumber(share, { style: "percent" }) })}`}
          </span>
        )
      )}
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
