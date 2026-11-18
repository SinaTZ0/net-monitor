import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import type { CSSProperties } from "react";

import { formatDate } from "#/lib/locale";
import { formatBitRate } from "#/lib/traffic";
import { cn } from "#/lib/utils";
import type { MapSnapshot } from "#/orpc/map/contract";
import type { Throughput } from "#/orpc/tv/contract";
import { m } from "#/paraglide/messages";
import { TvPanel } from "#/routes/tv/components/tv-panel";
import { useCountUp } from "#/routes/tv/hooks/use-count-up";

/*===== Throughput Panel =====*/
// The traffic through the cores: what flows now, away from the core and toward it, in large numbers, and the last
// hour as two glowing areas. "Now" is the latest poll of every core link, so it moves with the map; the hour is the
// server's minute averages, with "now" as its last point so the line's end moves too.

const W = 400;
const CLOCK = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;
const H = 150;

/** Now's traffic on the core's own links, as the map has it: one end a core, the other not. */
function trafficNow(snapshots: MapSnapshot[]): { down: number; up: number } {
  const kinds = new Map(snapshots.flatMap((snapshot) => snapshot.devices.map((device) => [device.id, device.kind])));
  const seen = new Set<number>();
  let down = 0;
  let up = 0;
  for (const link of snapshots.flatMap((snapshot) => snapshot.links)) {
    if (seen.has(link.id) || !link.traffic || link.bDeviceId === null) continue;
    seen.add(link.id);
    if ((kinds.get(link.aDeviceId) === "core") === (kinds.get(link.bDeviceId) === "core")) continue;
    down += link.traffic.downBps;
    up += link.traffic.upBps;
  }
  return { down, up };
}

/** A round top for the chart: 1, 2 or 5 times a power of ten, at or above `max`. */
function niceMax(max: number): number {
  if (max <= 0) return 1e6;
  const power = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 5, 10]) if (step * power >= max) return step * power;
  return 10 * power;
}

export function ThroughputPanel({
  snapshots,
  throughput,
  now,
}: {
  snapshots: MapSnapshot[];
  throughput: Throughput;
  now: number;
}) {
  const live = trafficNow(snapshots);
  const points = [...throughput.points, { t: new Date(now), ...live }];
  // The hour, or less while the poller hasn't been running that long, so the chart is never mostly empty.
  const from = Math.max(now - 3600_000, Math.min(points[0].t.getTime(), now - 10 * 60_000));
  const top = niceMax(Math.max(...points.map((point) => Math.max(point.down, point.up))));
  const x = (time: number) => ((time - from) / (now - from)) * W;
  const y = (bps: number) => H - (bps / top) * (H - 6);
  const last = points.at(-1)!;
  const empty = throughput.points.length === 0 && live.down === 0 && live.up === 0;

  const area = (key: "down" | "up") => {
    const line = points.map((point) => `${x(point.t.getTime()).toFixed(1)},${y(point[key]).toFixed(1)}`).join("L");
    return {
      line: `M${line}`,
      fill: `M${x(points[0].t.getTime()).toFixed(1)},${H}L${line}L${x(now).toFixed(1)},${H}Z`,
    };
  };

  return (
    <TvPanel
      title={m.tv_traffic_title()}
      aside={<span className="text-caption text-muted-foreground">{m.tv_traffic_hour()}</span>}
      className="flex-1"
    >
      {/*===== Now =====*/}
      <dl className="flex flex-col gap-2">
        <Rate label={m.tv_traffic_down()} bps={live.down} tone="down" />
        <Rate label={m.tv_traffic_up()} bps={live.up} tone="up" />
      </dl>

      {/*===== Last Hour =====*/}
      {empty ? (
        <p className="grid flex-1 place-items-center text-body-sm text-muted-foreground">{m.tv_traffic_empty()}</p>
      ) : (
        <div className="relative mb-5 min-h-24 flex-1" dir="ltr">
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden className="absolute inset-0 size-full">
            <defs>
              <linearGradient id="tv-down-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.45" />
                <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
              </linearGradient>
              <linearGradient id="tv-up-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--info)" stopOpacity="0.35" />
                <stop offset="100%" stopColor="var(--info)" stopOpacity="0" />
              </linearGradient>
            </defs>
            {[0.25, 0.5, 0.75].map((share) => (
              <line
                key={share}
                x1={0}
                x2={W}
                y1={H * share}
                y2={H * share}
                className="stroke-border"
                strokeDasharray="2 4"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            <path d={area("up").fill} fill="url(#tv-up-fill)" className="tv-fade" />
            <path d={area("down").fill} fill="url(#tv-down-fill)" className="tv-fade" />
            <path
              d={area("up").line}
              fill="none"
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
              className="stroke-info"
            />
            <path
              d={area("down").line}
              fill="none"
              strokeWidth={2.5}
              vectorEffect="non-scaling-stroke"
              className="stroke-primary"
            />
          </svg>
          {/* The lines' live ends, as lit dots: HTML, so the stretched chart doesn't stretch them. */}
          <EndDot x={x(now) / W} y={y(last.down) / H} className="bg-primary" />
          <EndDot x={x(now) / W} y={y(last.up) / H} className="bg-info" />
          <span className="absolute start-0 top-0 text-caption text-muted-foreground tabular-nums">
            {formatBitRate(top)}
          </span>
          {/* The chart's two ends in time. The chart runs left to right in both languages, as time does on a clock. */}
          <span className="absolute -bottom-5 left-0 text-caption text-muted-foreground tabular-nums">
            {formatDate(from, CLOCK)}
          </span>
          <span className="absolute right-0 -bottom-5 text-caption text-muted-foreground tabular-nums">
            {formatDate(now, CLOCK)}
          </span>
        </div>
      )}
    </TvPanel>
  );
}

function Rate({ label, bps, tone }: { label: string; bps: number; tone: "down" | "up" }) {
  const shown = useCountUp(bps);
  const Icon = tone === "down" ? ArrowDownIcon : ArrowUpIcon;
  return (
    // One line when the panel is wide enough, the number under its label when it isn't.
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 rounded-md bg-muted px-3 py-1.5 ring-1 ring-border">
      <dt className="flex items-center gap-1.5 text-body-sm whitespace-nowrap text-muted-foreground">
        <Icon aria-hidden className={cn("size-3.5", tone === "down" ? "text-primary" : "text-info")} />
        {label}
      </dt>
      <dd
        className={cn(
          "text-h2 whitespace-nowrap tabular-nums tv-glow-text",
          tone === "down" ? "text-primary" : "text-info",
        )}
      >
        {formatBitRate(shown)}
      </dd>
    </div>
  );
}

function EndDot({ x, y, className }: { x: number; y: number; className: string }) {
  return (
    <span
      aria-hidden
      className={cn("tv-at size-2.5 -translate-1/2 tv-live-dot rounded-full", className)}
      style={{ "--x": `${(x * 100).toFixed(2)}%`, "--y": `${(y * 100).toFixed(2)}%` } as CSSProperties}
    />
  );
}
