import { CableIcon, CircleCheckBigIcon, ClockIcon, GaugeIcon, ShieldAlertIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { DeviceGlyph } from "#/components/shared/device-icon/device-icon";
import { DEVICE_STATE_LOOK } from "#/components/shared/device-state/device-state";
import { buildWall, isAlert } from "#/components/shared/status-wall/status-wall-model";
import type { DeviceCell, LinkCell, Problem, WallCell } from "#/components/shared/status-wall/status-wall-model";
import { formatDuration, formatNumber } from "#/lib/locale";
import { formatBitRate } from "#/lib/traffic";
import { cn } from "#/lib/utils";
import type { MapSnapshot } from "#/orpc/map/contract";
import { m } from "#/paraglide/messages";

/*===== Status Wall =====*/
// The map's compact view, made for the wall screen (PLAN.md 3.7): every device one cell, filling the space, problems
// first, lit in their colour, twice the size, each saying what is wrong, where and for how long; the healthy ones calm
// green cells. Links that are down or full and devices with failed logins get cells of their own. Read from across
// the room by colour and count, then by the message.

type Size = "page" | "wall";

/** How each problem looks: its icon, its word for the counts, and its cell's fill and ink. */
export const PROBLEM_LOOK: Record<Problem, { icon: LucideIcon; count: () => string; cell: string; ink: string }> = {
  // Solid fills: something is down. The text takes the page's background, which reads on every one of them.
  down: {
    icon: DEVICE_STATE_LOOK.down.icon,
    count: DEVICE_STATE_LOOK.down.label,
    cell: "bg-destructive text-background",
    ink: "text-destructive",
  },
  unreachable: {
    icon: DEVICE_STATE_LOOK.unreachable.icon,
    count: DEVICE_STATE_LOOK.unreachable.label,
    cell: "bg-muted-foreground text-background",
    ink: "text-muted-foreground",
  },
  degraded: {
    icon: DEVICE_STATE_LOOK.degraded.icon,
    count: DEVICE_STATE_LOOK.degraded.label,
    cell: "bg-warning text-background",
    ink: "text-warning",
  },
  "link-down": {
    icon: CableIcon,
    count: m.status_wall_count_link_down,
    cell: "bg-(--map-link-down) text-background",
    ink: "text-(--map-link-down)",
  },
  // Outlined: up, but worth a look.
  "link-full": {
    icon: GaugeIcon,
    count: m.status_wall_count_link_full,
    cell: "bg-card text-foreground ring-3 ring-(--map-traffic-high) ring-inset",
    ink: "text-(--map-traffic-high)",
  },
  logins: {
    icon: ShieldAlertIcon,
    count: m.status_wall_count_logins,
    cell: "bg-card text-foreground ring-3 ring-destructive ring-inset",
    ink: "text-destructive",
  },
  unknown: {
    icon: DEVICE_STATE_LOOK.unknown.icon,
    count: DEVICE_STATE_LOOK.unknown.label,
    cell: "border border-dashed border-muted-foreground/60 bg-muted text-foreground",
    ink: "text-muted-foreground",
  },
};

const UP_CELL = "bg-success-surface text-foreground ring-1 ring-success/30 ring-inset";

export type StatusWallProps = {
  snapshots: MapSnapshot[];
  /**
   * When the data was read (the query's `dataUpdatedAt`): durations count from it, so the server and the browser draw
   * the same text, and they move on with each refresh.
   */
  now: number;
  /** `wall`: the wall screen's larger type, and nothing to click. */
  size?: Size;
  onOpenDevice?: (deviceId: number) => void;
  onOpenLink?: (linkId: number) => void;
};

export function StatusWall({ snapshots, now, size = "page", onOpenDevice, onOpenLink }: StatusWallProps) {
  const wall = buildWall(snapshots);
  const several = snapshots.length > 1;
  const alerts = wall.counts.filter(({ problem }) => isAlert(problem));

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {/*===== Count =====*/}
      <div className="flex flex-wrap items-center gap-x-8 gap-y-2 px-1">
        <p className="flex items-baseline gap-2">
          <span className={cn("text-success tabular-nums", size === "wall" ? "text-display" : "text-stat")}>
            {formatNumber(wall.up)}
          </span>
          <span className="text-h3">{m.status_wall_up_of({ total: wall.total })}</span>
        </p>
        {alerts.length === 0 && (
          <p className="flex items-center gap-2 text-h3 text-success">
            <CircleCheckBigIcon aria-hidden className="size-7" />
            {m.status_wall_all_clear()}
          </p>
        )}
        <ul className="flex flex-wrap items-center gap-x-6 gap-y-2" aria-label={m.status_wall_problems()}>
          {wall.counts.map(({ problem, count }) => {
            const look = PROBLEM_LOOK[problem];
            const Icon = look.icon;
            return (
              <li key={problem} className="flex items-center gap-2">
                <Icon aria-hidden className={cn("size-6 shrink-0", look.ink)} />
                <span className={cn("tabular-nums", size === "wall" ? "text-h1" : "text-h2", look.ink)}>
                  {formatNumber(count)}
                </span>
                <span className="text-body text-muted-foreground">{look.count()}</span>
              </li>
            );
          })}
        </ul>
      </div>

      {/*===== Cells =====*/}
      <ul
        aria-label={m.status_wall_cells()}
        className={cn(
          "grid gap-1.5",
          size === "wall"
            ? "min-h-0 flex-1 auto-rows-fr grid-cols-status-wall-tv"
            : "auto-rows-status-wall grid-cols-status-wall",
        )}
      >
        {wall.cells.map((cell) => (
          <li key={cell.key} className={cn("min-h-14", isAlert(cell.problem) && "col-span-2 row-span-2")}>
            <Cell
              cell={cell}
              size={size}
              several={several}
              now={now}
              onOpenDevice={onOpenDevice}
              onOpenLink={onOpenLink}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

/*===== Cell Text =====*/

/** What a problem cell says: what is wrong, why, and a link's ports. The wall screen's problem list says the same. */
export function cellMessage(cell: WallCell): { title: string; reason: string | null; ports: string | null } {
  if (cell.kind === "link") {
    const down = cell.problem === "link-down";
    return {
      title: down
        ? m.status_wall_link_down()
        : m.map_link_utilisation({ percent: formatNumber(cell.share, { style: "percent" }) }),
      reason: down ? null : formatBitRate(cell.bps),
      ports: cell.ports,
    };
  }
  const { device, problem } = cell;
  return {
    title:
      problem === "logins"
        ? m.status_wall_logins({ count: device.activity.failedLogins })
        : DEVICE_STATE_LOOK[device.state].label(),
    reason:
      problem === "down"
        ? m.status_wall_reason_down()
        : problem === "unreachable"
          ? cell.parent
            ? m.status_wall_reason_unreachable({ name: cell.parent.name })
            : m.status_wall_reason_unreachable_plain()
          : problem === "degraded"
            ? m.status_wall_reason_degraded()
            : null,
    ports: null,
  };
}

/** How long a problem has lasted, counted to `now`; null when that isn't known or doesn't apply (failed logins). */
export function cellDuration(cell: WallCell, now: number): string | null {
  if (cell.kind === "link") {
    return cell.problem === "link-down" && cell.link.downSince
      ? formatDuration(now - cell.link.downSince.getTime())
      : null;
  }
  return isAlert(cell.problem) && cell.problem !== "logins" && cell.device.since
    ? formatDuration(now - cell.device.since.getTime())
    : null;
}

/*===== Cell =====*/

function Cell({
  cell,
  size,
  several,
  now,
  onOpenDevice,
  onOpenLink,
}: {
  cell: WallCell;
  size: Size;
  several: boolean;
  now: number;
  onOpenDevice?: (deviceId: number) => void;
  onOpenLink?: (linkId: number) => void;
}) {
  const alert = isAlert(cell.problem);
  const classes = cn(
    "flex size-full flex-col justify-between gap-1 overflow-hidden rounded-md text-start",
    alert ? "p-3" : "p-2",
    cell.problem ? PROBLEM_LOOK[cell.problem].cell : UP_CELL,
  );
  const body =
    cell.kind === "device" ? (
      <DeviceBody cell={cell} size={size} several={several} now={now} />
    ) : (
      <LinkBody cell={cell} size={size} several={several} now={now} />
    );

  /*------ Clickable on the Page ------*/
  const open =
    size === "page"
      ? cell.kind === "device"
        ? onOpenDevice && (() => onOpenDevice(cell.device.id))
        : onOpenLink && (() => onOpenLink(cell.link.id))
      : undefined;
  if (!open) return <div className={classes}>{body}</div>;
  return (
    <button
      type="button"
      className={cn(
        classes,
        "cursor-pointer outline-none hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid",
      )}
      aria-label={
        cell.kind === "device"
          ? m.map_device_label({ name: cell.device.name, state: DEVICE_STATE_LOOK[cell.device.state].label() })
          : m.status_wall_link_open({ name: cell.name, problem: PROBLEM_LOOK[cell.problem].count() })
      }
      onClick={open}
    >
      {body}
    </button>
  );
}

/** A device's cell: its name, then for a problem what is wrong and why, then where and for how long. */
function DeviceBody({ cell, size, several, now }: { cell: DeviceCell; size: Size; several: boolean; now: number }) {
  const { device, problem } = cell;
  const alert = isAlert(problem);
  const where = [several ? cell.building : null, cell.area];
  return (
    <>
      <span className="flex items-center gap-1.5">
        {device.kind === "other" && (
          <DeviceGlyph device={device} aria-hidden className="size-3.5 shrink-0 opacity-70" />
        )}
        <Name alert={alert} size={size}>
          {device.name}
        </Name>
        {problem !== "logins" && device.activity.failedLogins > 0 && (
          <ShieldAlertIcon aria-hidden className={cn("ms-auto size-4 shrink-0", !alert && "text-destructive")} />
        )}
      </span>

      {/*------ What Is Wrong ------*/}
      {alert && <Message problem={problem} size={size} {...cellMessage(cell)} />}

      <Footer
        where={where}
        quiet={!alert}
        size={size}
        duration={cellDuration(cell, now)}
        note={problem === "unknown" ? m.status_wall_reason_unknown() : null}
      />
    </>
  );
}

/** A link's cell: its two ends, then down or how full, then its ports, where and for how long. */
function LinkBody({ cell, size, several, now }: { cell: LinkCell; size: Size; several: boolean; now: number }) {
  return (
    <>
      <span className="flex items-center gap-1.5">
        <Name alert size={size}>
          {cell.name}
        </Name>
      </span>
      <Message problem={cell.problem} size={size} {...cellMessage(cell)} />
      <Footer
        where={[several ? cell.building : null]}
        quiet={false}
        size={size}
        duration={cellDuration(cell, now)}
        note={null}
      />
    </>
  );
}

/*===== Cell Parts =====*/

/** A hostname, left to right in every language, cut short with an ellipsis rather than wrapped. */
function Name({ alert, size, children }: { alert: boolean; size: Size; children: ReactNode }) {
  return (
    <span
      dir="ltr"
      className={cn(
        "min-w-0 truncate font-semibold",
        alert ? (size === "wall" ? "text-h2" : "text-h3") : size === "wall" ? "text-body" : "text-body-sm",
      )}
    >
      {children}
    </span>
  );
}

/** What is wrong, in the cell's own ink since its fill already carries the colour: the icon and word, then why. */
function Message({
  problem,
  size,
  title,
  reason,
  ports = null,
}: {
  problem: Problem;
  size: Size;
  title: string;
  reason: string | null;
  ports?: string | null;
}) {
  const look = PROBLEM_LOOK[problem];
  const Icon = look.icon;
  // The outlined cells keep the page's text colour, so their icon takes the problem's.
  const outlined = problem === "link-full" || problem === "logins";
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className={cn("flex items-center gap-1.5", size === "wall" ? "text-h3" : "text-h4")}>
        <Icon aria-hidden className={cn("size-5 shrink-0", outlined && look.ink)} />
        <span className="min-w-0 truncate">{title}</span>
      </span>
      {reason && <span className={cn("line-clamp-2", size === "wall" ? "text-body-lg" : "text-body")}>{reason}</span>}
      {ports && (
        <span dir="ltr" className="truncate text-start font-mono text-body-sm opacity-80">
          {ports}
        </span>
      )}
    </span>
  );
}

/** Where the cell is, and for a problem how long it has lasted. Each place is isolated so a Persian name keeps its
 * order in an English line and the other way round. */
function Footer({
  where,
  quiet,
  size,
  duration,
  note,
}: {
  where: (string | null)[];
  quiet: boolean;
  size: Size;
  duration: string | null;
  note: string | null;
}) {
  const places = [...where, note].filter((part): part is string => Boolean(part));
  return (
    <span className={cn("flex items-end justify-between gap-2", quiet ? "text-caption" : "text-body")}>
      <span
        className={cn(
          "min-w-0",
          size === "wall" ? "line-clamp-2" : "truncate",
          quiet ? "text-muted-foreground" : "opacity-85",
        )}
      >
        {places.map((part, index) => (
          <span key={part}>
            {index > 0 && " · "}
            <bdi>{part}</bdi>
          </span>
        ))}
      </span>
      {duration && (
        <span className={cn("flex shrink-0 items-center gap-1 tabular-nums", size === "wall" ? "text-h3" : "text-h4")}>
          <ClockIcon aria-hidden className="size-4" />
          {duration}
        </span>
      )}
    </span>
  );
}
