import { ArrowUpIcon } from "lucide-react";

import { DEVICE_STATE_LOOK, DeviceStateIcon } from "#/components/shared/device-state/device-state";
import { DEVICE_STATES } from "#/lib/network-constants";
import { m } from "#/paraglide/messages";

/*===== Map Legend =====*/
// What the map's colours and line styles mean. The states pair each colour with its icon; a line's colour says how full
// the link is (its label gives the numbers), its width how much it carries. A switch's link to the core is a cap on its
// top edge, coloured the same way.

const LINES = [
  { label: m.map_legend_low, className: "border-(--map-traffic-low)" },
  { label: m.map_legend_medium, className: "border-(--map-traffic-medium)" },
  { label: m.map_legend_high, className: "border-(--map-traffic-high)" },
  { label: m.map_legend_idle, className: "border-muted-foreground" },
  { label: m.map_legend_down, className: "border-dashed border-(--map-link-down)" },
  { label: m.map_legend_unknown, className: "border-dashed border-muted-foreground" },
];

export function MapLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-caption text-muted-foreground">
      <h2 className="sr-only">{m.map_legend_title()}</h2>
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {DEVICE_STATES.map((state) => (
          <li key={state} className="flex items-center gap-1.5">
            <DeviceStateIcon state={state} className="size-3.5" />
            <span aria-hidden>{DEVICE_STATE_LOOK[state].label()}</span>
          </li>
        ))}
      </ul>
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {LINES.map((line) => (
          <li key={line.className} className="flex items-center gap-1.5">
            <span aria-hidden className={`inline-block w-6 border-t-2 ${line.className}`} />
            {line.label()}
          </li>
        ))}
      </ul>
      <p className="flex items-center gap-1.5">
        <span
          aria-hidden
          className="flex h-4 items-center gap-0.5 rounded-full border border-muted-foreground px-1.5 text-map-label text-foreground tabular-nums"
        >
          <ArrowUpIcon className="size-2.5" />
          24
        </span>
        {m.map_legend_uplink()}
      </p>
      <p>{m.map_legend_traffic()}</p>
    </div>
  );
}
