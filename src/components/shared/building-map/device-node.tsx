import { Handle, Position, useUpdateNodeInternals } from "@xyflow/react";
import type { NodeProps } from "@xyflow/react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { CableIcon, KeyRoundIcon, PencilLineIcon, ShieldAlertIcon } from "lucide-react";

import type { DeviceNode as DeviceNodeType } from "#/components/shared/building-map/build-map-graph";
import { useFitDevice, useMapActions } from "#/components/shared/building-map/map-actions";
import { PortHandle } from "#/components/shared/building-map/port-handle";
import { UplinkCaps } from "#/components/shared/building-map/uplink-cap";
import { DeviceGlyph } from "#/components/shared/device-icon/device-icon";
import { DeviceMenu, useDeviceMenu } from "#/components/shared/device-menu/device-menu";
import { DEVICE_STATE_LOOK, DeviceStateIcon } from "#/components/shared/device-state/device-state";
import { formatNumber } from "#/lib/locale";
import { kindHasTerminal } from "#/lib/network-constants";
import { cn } from "#/lib/utils";
import { m } from "#/paraglide/messages";

/*===== Device Node =====*/
// A switch is the diagram's box: icon, hostname, address, with its linked ports on the edges. An AP is a smaller box.
// The border and icon carry the state: green up, red down, grey unreachable, amber degraded, dashed before any data.
// Small chips on the top edge count the last hour's logins, failed logins and configuration changes (PLAN.md 3.7); its
// links to a core are caps at the edge's other end (`uplink-cap.tsx`).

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

export function DeviceNode({ id, data, width, selected }: NodeProps<DeviceNodeType>) {
  const { editing, onOpenDevice, onDrawLink, deviceMenu } = useMapActions();
  const menu = useDeviceMenu();
  const { device, ports, uplinks, dimmed } = data;

  /*------ Handles ------*/
  // Arranging, an other device's link is drawn from a handle of its own. React Flow measures a node's handles only with
  // the node, so the node is measured again when they change (a link drawn or removed, the link handle shown): a
  // handle it hasn't measured gets no line, and a drag from it never starts.
  const drawsLink = editing && onDrawLink !== undefined && device.kind === "other";
  const handlesKey = [drawsLink, ...ports.map((port) => `${port.id}:${port.side}:${port.offset ?? ""}`)].join(",");
  // Not on mount: React Flow measures a new node itself, and measuring every node again then spoils the first fit.
  const updateNodeInternals = useUpdateNodeInternals();
  const measuredKey = useRef(handlesKey);
  useEffect(() => {
    if (measuredKey.current === handlesKey) return;
    measuredKey.current = handlesKey;
    updateNodeInternals(id);
  }, [handlesKey, id, updateNodeInternals]);

  /*------ Fit the Text ------*/
  // Each line truncates in the box it has; what it cuts off is how much wider the box must be. Measured again once the
  // fonts have loaded, since a fallback font has other widths. Measured as a ratio of on-screen boxes: `scrollWidth`
  // rounds, and a line a fraction of a pixel too wide still gets its ellipsis; the ratio cancels the map's zoom.
  const fitDevice = useFitDevice();
  const textRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const text = textRef.current;
      if (!text || width === undefined) return;
      const shown = text.getBoundingClientRect().width;
      if (shown === 0) return;
      const range = document.createRange();
      const needed = Math.max(
        ...[...text.children].map((line) => {
          range.selectNodeContents(line);
          return range.getBoundingClientRect().width;
        }),
      );
      const overflow = ((needed - shown) / shown) * text.clientWidth;
      if (overflow > 0) fitDevice(device.id, Math.ceil(width + overflow) + 1);
    };
    measure();
    let active = true;
    void document.fonts.ready.then(() => active && measure());
    return () => {
      active = false;
    };
    // The name and address aren't read, they are the trigger: new text is measured again.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [device.id, device.name, device.mgmtIp, width, fitDevice]);

  const isAp = device.kind === "ap";
  const hasMenu = deviceMenu === true && kindHasTerminal(device.kind);

  const body = (
    <>
      <span
        className={cn(
          "flex shrink-0 items-center justify-center rounded-sm bg-primary/15 text-brand-text ring-1 ring-primary/30",
          isAp ? "size-6" : "size-9",
        )}
      >
        <DeviceGlyph device={device} className={isAp ? "size-3.5" : "size-5"} />
      </span>
      <span ref={textRef} className="flex min-w-0 flex-1 flex-col text-start">
        <span className={cn("truncate font-medium text-foreground", isAp ? "text-caption" : "text-body-sm")}>
          {device.name}
        </span>
        <span className="truncate font-mono text-caption text-muted-foreground tabular-nums">{device.mgmtIp}</span>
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
    // Picked in arrange mode, or pointed at from the devices panel.
    selected && "ring-2 ring-ring ring-offset-2 ring-offset-background",
  );

  const label = [
    m.map_device_label({
      name: device.name,
      state: DEVICE_STATE_LOOK[device.state].label(),
    }),
    activityText(device.activity),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      {/* In edit mode the box is what you drag, so it opens nothing. */}
      {editing ? (
        <div className={cn(classes, "cursor-grab")}>{body}</div>
      ) : hasMenu ? (
        // Two buttons side by side in the box, since a button can't hold another: the device's, and its menu's.
        <div className={cn(classes, "pe-1 hover:shadow-md")} onContextMenu={menu.onContextMenu}>
          <button
            type="button"
            className={cn(
              "flex min-w-0 flex-1 items-center gap-2.5 self-stretch rounded-sm outline-none",
              "focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid",
            )}
            aria-label={label}
            onClick={() => onOpenDevice(device.id)}
          >
            {body}
          </button>
          {/* `nopan`: React Flow would take the press for a pan and swallow it, and the menu opens on the press. Not
              `noPanClassName="nodrag"` on the canvas: React Flow puts that class on every draggable node, and
              `nodrag` then stops each one from being dragged. */}
          <DeviceMenu device={device} state={menu} triggerClassName="nodrag nopan -ms-1.5 shrink-0" />
        </div>
      ) : (
        <button
          type="button"
          className={cn(
            classes,
            "outline-none hover:shadow-md focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid",
          )}
          aria-label={label}
          onClick={() => onOpenDevice(device.id)}
        >
          {body}
        </button>
      )}
      {/* Beside the box, not in it: a cap is a button of its own, and a button can't hold another. */}
      <UplinkCaps uplinks={uplinks} dimmed={dimmed} />
      {ports.map((port) => (
        <PortHandle key={port.id} {...port} />
      ))}
      {/* Arranging: an other device's link is drawn from here to its switch or hub. The devices panel's menu does it
          without a pointer. */}
      {drawsLink && (
        <Handle
          id="draw-link"
          type="source"
          position={Position.Bottom}
          isConnectable
          title={m.map_link_draw({ name: device.name })}
          className="map-link-handle"
        >
          <CableIcon aria-hidden className="pointer-events-none size-3" />
        </Handle>
      )}
    </>
  );
}
