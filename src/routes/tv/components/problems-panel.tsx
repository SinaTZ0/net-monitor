import { CircleCheckBigIcon, ClockIcon } from "lucide-react";
import type { CSSProperties } from "react";

import { DeviceGlyph } from "#/components/shared/device-icon/device-icon";
import { cellDuration, cellMessage, PROBLEM_LOOK } from "#/components/shared/status-wall/status-wall";
import { buildWall, isAlert } from "#/components/shared/status-wall/status-wall-model";
import type { WallCell } from "#/components/shared/status-wall/status-wall-model";
import { formatDuration, formatNumber } from "#/lib/locale";
import { cn } from "#/lib/utils";
import type { MapSnapshot } from "#/orpc/map/contract";
import { m } from "#/paraglide/messages";
import { TvPanel } from "#/routes/tv/components/tv-panel";

/*===== Problems Panel =====*/
// What is wrong now, worst first, in the status wall's words: each problem a card with its colour down the reading
// start, what is wrong, why, where and for how long. With nothing wrong it says so, large and green, with how long
// the network has been quiet.

/** Cards shown; the rest are counted. The map's callouts still mark every one. */
const SHOWN = 4;

/** The problem's colour down the card's start edge, from the same tokens as its status wall cell. */
const EDGE: Record<NonNullable<WallCell["problem"]>, string> = {
  down: "border-destructive",
  unreachable: "border-muted-foreground",
  degraded: "border-warning",
  "link-down": "border-(--map-link-down)",
  "link-full": "border-(--map-traffic-high)",
  logins: "border-destructive",
  unknown: "border-muted-foreground",
};

export function ProblemsPanel({
  snapshots,
  now,
  lastOutageAt,
}: {
  snapshots: MapSnapshot[];
  now: number;
  lastOutageAt: Date | null;
}) {
  const problems = buildWall(snapshots).cells.filter((cell) => isAlert(cell.problem));
  const several = snapshots.length > 1;

  return (
    <TvPanel
      title={m.tv_problems_title()}
      aside={
        problems.length > 0 && (
          <span className="grid h-7 min-w-7 place-items-center rounded-full bg-destructive px-2 text-h4 text-background tabular-nums">
            {formatNumber(problems.length)}
          </span>
        )
      }
    >
      {problems.length === 0 ? (
        /*===== All Clear =====*/
        <div className="flex items-center gap-4 rounded-md bg-success-surface px-4 py-4 ring-1 ring-success/30">
          <span className="relative grid size-14 shrink-0 place-items-center">
            <span aria-hidden className="absolute inset-0 tv-breathe rounded-full bg-success/15" />
            <CircleCheckBigIcon aria-hidden className="size-9 text-success" />
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="text-h3 text-success">{m.tv_all_clear_title()}</span>
            <span className="text-body-sm text-muted-foreground">
              {lastOutageAt
                ? m.tv_last_outage({ duration: formatDuration(now - lastOutageAt.getTime()) })
                : m.tv_no_outage()}
            </span>
          </span>
        </div>
      ) : (
        /*===== Cards =====*/
        <ul className="flex flex-col gap-2">
          {problems.slice(0, SHOWN).map((cell, index) => (
            <ProblemCard key={cell.key} cell={cell} now={now} several={several} index={index} />
          ))}
          {problems.length > SHOWN && (
            <li className="px-1 text-body-sm text-muted-foreground">
              {m.tv_more_problems({ count: problems.length - SHOWN })}
            </li>
          )}
        </ul>
      )}
    </TvPanel>
  );
}

function ProblemCard({ cell, now, several, index }: { cell: WallCell; now: number; several: boolean; index: number }) {
  const problem = cell.problem!;
  const look = PROBLEM_LOOK[problem];
  const Icon = look.icon;
  const message = cellMessage(cell);
  const duration = cellDuration(cell, now);
  const where = cell.kind === "device" ? [several ? cell.building : null, cell.area] : [several ? cell.building : null];
  const name = cell.kind === "device" ? cell.device.name : cell.name;

  return (
    <li
      className={cn(
        "flex tv-feed-in flex-col gap-1 rounded-md border-s-4 bg-muted px-3 py-2 ring-1 ring-border",
        EDGE[problem],
      )}
      style={{ "--delay": `${(0.4 + index * 0.12).toFixed(2)}s` } as CSSProperties}
    >
      <span className="flex items-center gap-2">
        {cell.kind === "device" && cell.device.kind === "other" && (
          <DeviceGlyph device={cell.device} aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        )}
        <span dir="ltr" className="min-w-0 truncate font-mono text-h4">
          {name}
        </span>
        {duration && (
          <span className="ms-auto flex shrink-0 items-center gap-1 text-body-sm text-muted-foreground tabular-nums">
            <ClockIcon aria-hidden className="size-3.5" />
            {duration}
          </span>
        )}
      </span>
      <span className={cn("flex items-center gap-1.5 text-body", look.ink)}>
        <Icon aria-hidden className="size-4 shrink-0" />
        <span className="min-w-0 truncate font-semibold">{message.title}</span>
      </span>
      {(message.reason || where.some(Boolean)) && (
        <span className="truncate text-body-sm text-muted-foreground">
          {[message.reason, ...where].filter(Boolean).map((part, partIndex) => (
            <span key={part}>
              {partIndex > 0 && " · "}
              <bdi>{part}</bdi>
            </span>
          ))}
        </span>
      )}
    </li>
  );
}
