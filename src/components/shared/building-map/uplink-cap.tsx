import { ArrowUpIcon, ServerIcon } from "lucide-react";
import { useState } from "react";

import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/primitive/tooltip/tooltip";
import type { UplinkTag } from "#/components/shared/building-map/build-map-graph";
import { useMapActions } from "#/components/shared/building-map/map-actions";
import { hasTraffic } from "#/components/shared/building-map/build-map-graph";
import { DownSince, LinkTooltip, TrafficRates } from "#/components/shared/building-map/traffic-edge";
import { cn } from "#/lib/utils";
import { m } from "#/paraglide/messages";

/*===== Uplink Caps =====*/
// A switch's links to a core, as caps on its top edge instead of lines: every switch has one, and a line to a core
// box (or across to the other building, where the core may be) would cross the whole map. Each cap reads
// `↑ 24 │ core 15 │ ↓12M │ ↑3M`: this switch's port, the core's, and the traffic now. Its border is coloured like a
// line would be (`.map-uplink` in src/styles.css): purple and dashed when the link went down, with "down since" in place
// of the traffic, grey and dashed when nothing says how it is. A click opens the link's
// chart, as a line's label does.

export function UplinkCaps({ uplinks, dimmed }: { uplinks: UplinkTag[]; dimmed: boolean }) {
  if (uplinks.length === 0) return null;
  return (
    // Sitting on the top edge, above the name, at its start: the activity chips sit at its end.
    <div className={cn("absolute start-3 bottom-full -mb-1 flex gap-1.5 transition-opacity", dimmed && "opacity-35")}>
      {uplinks.map((uplink) => (
        <UplinkCap key={uplink.link.id} uplink={uplink} />
      ))}
    </div>
  );
}

function UplinkCap({ uplink }: { uplink: UplinkTag }) {
  const { editing, onOpenLink } = useMapActions();
  const [hovered, setHovered] = useState(false);
  const traffic = hasTraffic(uplink.level) ? uplink.link.traffic : null;
  const downSince = uplink.level === "down" ? uplink.link.downSince : null;

  const body = (
    <>
      <span aria-hidden className="flex items-center gap-0.5 bg-(--uplink)/15 ps-1 pe-1.5 font-semibold">
        <ArrowUpIcon aria-hidden className="size-3 text-(--uplink)" />
        {uplink.port}
      </span>
      <span aria-hidden className="flex items-center gap-1 border-s border-(--uplink)/40 px-1.5">
        <ServerIcon aria-hidden className="size-3 text-muted-foreground" />
        {/* In the page's direction, though the canvas is left to right: in Persian the word reads first, from the
            right. The port stays left to right, so a channel's `11-12` doesn't turn into `12-11`. */}
        <span dir="auto" className="flex gap-1">
          <span className="text-muted-foreground">{m.map_core_short()}</span>
          <bdi dir="ltr" className="font-semibold">
            {uplink.corePort}
          </bdi>
        </span>
      </span>
      {(traffic || downSince) && (
        <span
          aria-hidden
          className="flex items-center border-s border-(--uplink)/40 px-1.5 font-mono text-map-label text-muted-foreground"
        >
          {downSince ? <DownSince since={downSince} /> : traffic && <TrafficRates traffic={traffic} />}
        </span>
      )}
    </>
  );
  const className =
    "map-uplink flex h-5 items-stretch overflow-hidden rounded-full border-2 border-(--uplink) bg-card text-map-label whitespace-nowrap text-foreground tabular-nums shadow-xs";
  const label = m.map_uplink_label({ port: uplink.port, name: uplink.core.name, corePort: uplink.corePort });

  // The wall screen and edit mode: the cap alone. In edit mode it lets the drag through to the switch.
  if (!onOpenLink || editing) {
    return (
      <span data-level={uplink.level} className={cn(className, "pointer-events-none")}>
        {body}
        <span className="sr-only">{label}</span>
      </span>
    );
  }

  return (
    <Tooltip onOpenChange={setHovered}>
      <TooltipTrigger
        render={
          <button
            type="button"
            data-level={uplink.level}
            className={cn(
              className,
              "nodrag nopan cursor-pointer outline-none hover:shadow-md focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid",
            )}
            aria-label={label}
            onClick={() => onOpenLink(uplink.link.id)}
          />
        }
      >
        {body}
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-none flex-col items-start">
        {traffic || downSince ? (
          <LinkTooltip
            linkId={uplink.link.id}
            name={uplink.name}
            traffic={traffic}
            downSince={downSince}
            enabled={hovered}
          />
        ) : (
          <span dir="ltr" className="font-medium">
            {uplink.name}
          </span>
        )}
      </TooltipContent>
    </Tooltip>
  );
}
