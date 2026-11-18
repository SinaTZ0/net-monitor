import type { CSSProperties } from "react";

import { formatNumber } from "#/lib/locale";
import { cn } from "#/lib/utils";
import type { MapDevice, MapSnapshot } from "#/orpc/map/contract";
import { m } from "#/paraglide/messages";
import { TvPanel } from "#/routes/tv/components/tv-panel";
import { useCountUp } from "#/routes/tv/hooks/use-count-up";

/*===== Health Panel =====*/
// The share of devices up, as a gauge with a watch-face of ticks that light up to it, then the same count for each
// kind of device. Green while every device is up; amber when some are degraded or out of reach; red when one is down.

const TICKS = 72;
const SIZE = 240;
const MID = SIZE / 2;

/** A tick's end, rounded: the server's and the browser's cosine can differ in the last digits, and must hydrate. */
const tickPoint = (angle: number, r: number) => ({
  x: Math.round((MID + Math.cos(angle) * r) * 100) / 100,
  y: Math.round((MID + Math.sin(angle) * r) * 100) / 100,
});

type Tone = "success" | "warning" | "destructive";

const TONE = {
  success: { ink: "text-success", stroke: "stroke-success", bar: "bg-success" },
  warning: { ink: "text-warning", stroke: "stroke-warning", bar: "bg-warning" },
  destructive: { ink: "text-destructive", stroke: "stroke-destructive", bar: "bg-destructive" },
} as const;

function toneOf(devices: MapDevice[]): Tone {
  if (devices.some((device) => device.state === "down")) return "destructive";
  if (devices.some((device) => device.state === "degraded" || device.state === "unreachable")) return "warning";
  return "success";
}

export function HealthPanel({ snapshots }: { snapshots: MapSnapshot[] }) {
  const devices = snapshots.flatMap((snapshot) =>
    snapshot.devices.filter((device) => device.buildingId === snapshot.building.id),
  );
  const up = devices.filter((device) => device.state === "up").length;
  const share = devices.length === 0 ? 1 : up / devices.length;
  const tone = toneOf(devices);
  const shown = useCountUp(share * 100);
  const lit = Math.round((shown / 100) * TICKS);

  const kinds = [
    {
      key: "switches",
      label: m.tv_kind_switches(),
      devices: devices.filter((d) => d.kind === "switch" || d.kind === "core"),
    },
    { key: "aps", label: m.tv_kind_aps(), devices: devices.filter((d) => d.kind === "ap") },
    { key: "other", label: m.tv_kind_other(), devices: devices.filter((d) => d.kind === "other") },
  ].filter((kind) => kind.devices.length > 0);

  return (
    <TvPanel title={m.tv_health_title()}>
      {/*===== Gauge =====*/}
      <div className="relative mx-auto aspect-square w-full max-w-60">
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden className="size-full -rotate-90">
          {Array.from({ length: TICKS }, (_, index) => {
            const angle = (index / TICKS) * 2 * Math.PI;
            const long = index % 6 === 0;
            const inner = tickPoint(angle, long ? 104 : 107);
            const outer = tickPoint(angle, 116);
            return (
              <line
                key={index}
                x1={inner.x}
                y1={inner.y}
                x2={outer.x}
                y2={outer.y}
                strokeWidth={long ? 2.5 : 1.5}
                strokeLinecap="round"
                className={index < lit ? TONE[tone].stroke : "stroke-border"}
              />
            );
          })}
          <circle cx={MID} cy={MID} r={88} fill="none" strokeWidth={12} className="stroke-muted" />
          <circle
            cx={MID}
            cy={MID}
            r={88}
            fill="none"
            strokeWidth={12}
            strokeLinecap="round"
            pathLength={100}
            strokeDasharray={100}
            strokeDashoffset={100 - share * 100}
            className={cn(TONE[tone].stroke, "tv-ring-fill")}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className={cn("text-display tabular-nums tv-glow-text", TONE[tone].ink)}>
            {formatNumber(shown / 100, { style: "percent", maximumFractionDigits: share < 1 ? 1 : 0 })}
          </span>
          <span className="text-body text-muted-foreground">
            {formatNumber(Math.round((shown / 100) * devices.length))} {m.tv_health_of({ total: devices.length })}
          </span>
        </div>
      </div>

      {/*===== By Kind =====*/}
      <dl className="flex flex-col gap-2.5">
        {kinds.map((kind) => {
          const kindUp = kind.devices.filter((device) => device.state === "up").length;
          return (
            <div key={kind.key} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-body-sm text-muted-foreground">{kind.label}</dt>
                <dd className="text-readout tabular-nums">
                  {formatNumber(kindUp)}
                  <span className="text-body-sm text-muted-foreground"> / {formatNumber(kind.devices.length)}</span>
                </dd>
              </div>
              <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className={cn(
                    "h-full w-(--share) rounded-full transition-all duration-1000",
                    TONE[toneOf(kind.devices)].bar,
                  )}
                  style={{ "--share": `${((kindUp / kind.devices.length) * 100).toFixed(1)}%` } as CSSProperties}
                />
              </div>
            </div>
          );
        })}
      </dl>
    </TvPanel>
  );
}
