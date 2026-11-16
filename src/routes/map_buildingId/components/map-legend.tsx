import { DEVICE_STATE_LOOK, DeviceStateIcon } from "#/components/shared/device-state/device-state";
import { DEVICE_STATES } from "#/lib/network-constants";
import { m } from "#/paraglide/messages";

/*===== Map Legend =====*/
// What the map's colours and line styles mean. The states pair each colour with its icon; the lines with their kind.

const LINES = [
  { label: m.map_legend_chain, className: "border-(--map-link-chain)" },
  { label: m.map_legend_uplink, className: "border-(--map-link-uplink)" },
  { label: m.map_legend_ap, className: "border-(--map-link-ap)" },
  { label: m.map_legend_problem, className: "border-dashed border-destructive" },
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
    </div>
  );
}
