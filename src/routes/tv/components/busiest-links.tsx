import type { CSSProperties } from "react";

import { formatNumber } from "#/lib/locale";
import { formatBitRate, utilisation, utilisationLevel } from "#/lib/traffic";
import { cn } from "#/lib/utils";
import type { MapSnapshot } from "#/orpc/map/contract";
import { m } from "#/paraglide/messages";
import { TvPanel } from "#/routes/tv/components/tv-panel";

/*===== Busiest Links =====*/
// The links carrying the most now, fullest first: their two ends, a bar of how full the busier direction is, in the
// map's traffic colours, and the rate. A link with no known speed ranks by its rate, after the ones that have one.

const SHOWN = 5;

const BAR = {
  low: "bg-(--map-traffic-low)",
  medium: "bg-(--map-traffic-medium)",
  high: "bg-(--map-traffic-high)",
} as const;

type Row = { id: number; name: string; bps: number; share: number | null };

function busiest(snapshots: MapSnapshot[]): Row[] {
  const names = new Map(snapshots.flatMap((snapshot) => snapshot.devices.map((device) => [device.id, device.name])));
  const rows = new Map<number, Row>();
  for (const link of snapshots.flatMap((snapshot) => snapshot.links)) {
    if (rows.has(link.id) || !link.traffic) continue;
    const bps = Math.max(link.traffic.downBps, link.traffic.upBps);
    if (bps <= 0) continue;
    const b = link.bDeviceId === null ? link.bLabel : names.get(link.bDeviceId);
    rows.set(link.id, {
      id: link.id,
      name: `${names.get(link.aDeviceId) ?? "?"} ↔ ${b ?? "?"}`,
      bps,
      share: utilisation({ bps, speedMbps: link.traffic.speedMbps }),
    });
  }
  return [...rows.values()].toSorted((a, b) => (b.share ?? -1) - (a.share ?? -1) || b.bps - a.bps).slice(0, SHOWN);
}

export function BusiestLinks({ snapshots }: { snapshots: MapSnapshot[] }) {
  const rows = busiest(snapshots);
  return (
    <TvPanel title={m.tv_busiest_title()}>
      {rows.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">{m.tv_traffic_empty()}</p>
      ) : (
        <ol className="flex flex-col gap-2.5">
          {rows.map((row) => {
            const level = row.share === null ? null : utilisationLevel(row.share);
            return (
              <li key={row.id} className="flex flex-col gap-1">
                <span className="flex items-baseline justify-between gap-3">
                  <span dir="ltr" className="min-w-0 truncate font-mono text-body-sm">
                    {row.name}
                  </span>
                  <span className="shrink-0 text-body-sm text-muted-foreground tabular-nums">
                    {row.share !== null && (
                      <span
                        className={cn("me-2 font-semibold", level === "high" ? "text-destructive" : "text-foreground")}
                      >
                        {formatNumber(row.share, { style: "percent" })}
                      </span>
                    )}
                    {formatBitRate(row.bps)}
                  </span>
                </span>
                <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <span
                    className={cn(
                      "block h-full w-(--share) rounded-full transition-all duration-1000",
                      level ? BAR[level] : "bg-muted-foreground",
                    )}
                    style={
                      {
                        "--share": `${Math.max(2, Math.min(100, (row.share ?? 0) * 100)).toFixed(1)}%`,
                      } as CSSProperties
                    }
                  />
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </TvPanel>
  );
}
