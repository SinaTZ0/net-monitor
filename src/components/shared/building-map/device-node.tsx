import type { NodeProps } from "@xyflow/react";
import { ArrowLeftRightIcon, KeyRoundIcon, PencilLineIcon, ServerIcon, ShieldAlertIcon, WifiIcon } from "lucide-react";

import type { DeviceNode as DeviceNodeType } from "#/components/shared/building-map/build-map-graph";
import { useMapActions } from "#/components/shared/building-map/map-actions";
import { PortHandle } from "#/components/shared/building-map/port-handle";
import { DEVICE_STATE_LOOK, DeviceStateIcon } from "#/components/shared/device-state/device-state";
import { formatNumber } from "#/lib/locale";
import { cn } from "#/lib/utils";
import { m } from "#/paraglide/messages";

/*===== Device Node =====*/
// A switch is the diagram's box: icon, hostname, address, with its linked ports on the edges. An AP is a smaller box.
// The border and icon carry the state: green up, red down, grey unreachable, amber degraded, dashed before any data.
// Small chips on the top edge count the last hour's logins, failed logins and configuration changes (PLAN.md 3.7).

const BORDER = {
  up: "border-success",
  down: "border-destructive bg-destructive-surface",
  unreachable: "border-muted-foreground/60 bg-muted",
  degraded: "border-warning bg-warning-surface",
  unknown: "border-dashed border-muted-foreground/60",
};

/** The last hour's activity as chips on the box's top edge; nothing when it was quiet. */
function ActivityChips({ activity }: { activity: DeviceNodeType["data"]["device"]["activity"] }) {
  const chips = [
    { key: "changes", count: activity.changes, icon: PencilLineIcon, tone: "text-foreground" },
    { key: "logins", count: activity.logins, icon: KeyRoundIcon, tone: "text-foreground" },
    { key: "failed", count: activity.failedLogins, icon: ShieldAlertIcon, tone: "text-destructive" },
  ].filter((chip) => chip.count > 0);
  if (chips.length === 0) return null;
  return (
    <span aria-hidden className="pointer-events-none absolute end-2 -top-2.5 flex gap-1">
      {chips.map(({ key, count, icon: Icon, tone }) => (
        <span
          key={key}
          className="flex items-center gap-0.5 rounded-full border bg-card px-1.5 text-map-label text-foreground tabular-nums shadow-xs"
        >
          <Icon className={cn("size-2.5", tone)} />
          {formatNumber(count)}
        </span>
      ))}
    </span>
  );
}

/** The activity in words, for the node's accessible name. */
function activityText(activity: DeviceNodeType["data"]["device"]["activity"]): string {
  if (activity.logins + activity.failedLogins + activity.changes === 0) return "";
  return m.map_device_activity({
    logins: formatNumber(activity.logins),
    failed: formatNumber(activity.failedLogins),
    changes: formatNumber(activity.changes),
  });
}

export function DeviceNode({ data }: NodeProps<DeviceNodeType>) {
  const { editing, onOpenDevice } = useMapActions();
  const { device, ports, dimmed } = data;
  const isAp = device.kind === "ap";
  const Icon = isAp ? WifiIcon : device.kind === "core" ? ServerIcon : ArrowLeftRightIcon;

  const body = (
    <>
      <span
        className={cn(
          "flex shrink-0 items-center justify-center rounded-sm bg-primary text-primary-foreground",
          isAp ? "size-6" : "size-9",
        )}
      >
        <Icon className={isAp ? "size-3.5" : "size-5"} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col text-start">
        <span className={cn("truncate font-medium text-foreground", isAp ? "text-caption" : "text-body-sm")}>
          {device.name}
        </span>
        <span className="truncate text-caption text-muted-foreground tabular-nums">{device.mgmtIp}</span>
      </span>
      <DeviceStateIcon state={device.state} />
      <ActivityChips activity={device.activity} />
    </>
  );
  const classes = cn(
    "relative flex size-full items-center rounded-md border-2 bg-card shadow-sm transition-opacity",
    isAp ? "gap-1.5 px-1.5" : "gap-2.5 ps-2 pe-3",
    BORDER[device.state],
    dimmed && "opacity-35",
  );

  return (
    <>
      {/* In edit mode the box is what you drag, so it opens nothing. */}
      {editing ? (
        <div className={cn(classes, "cursor-grab")}>{body}</div>
      ) : (
        <button
          type="button"
          className={cn(classes, "outline-none hover:shadow-md focus-visible:outline-2 focus-visible:outline-ring")}
          aria-label={[
            m.map_device_label({ name: device.name, state: DEVICE_STATE_LOOK[device.state].label() }),
            activityText(device.activity),
          ]
            .filter(Boolean)
            .join(" · ")}
          onClick={() => onOpenDevice(device.id)}
        >
          {body}
        </button>
      )}
      {ports.map((port) => (
        <PortHandle key={port.id} {...port} />
      ))}
    </>
  );
}
