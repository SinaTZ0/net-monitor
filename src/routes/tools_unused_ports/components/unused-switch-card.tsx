import { CircleCheckIcon, HourglassIcon, TriangleAlertIcon } from "lucide-react";

import { Badge } from "#/components/primitive/badge/badge";
import { formatDate } from "#/lib/locale";
import type { UnusedSwitch } from "#/orpc/ports/contract";
import { UNUSED_AFTER_DAYS, daysBetween } from "#/orpc/ports/unused";
import { m } from "#/paraglide/messages";
import { PortChips } from "#/routes/tools_unused_ports/components/port-chips";

/*===== Unused Switch Card =====*/
// One switch: how many of its access ports are unused, the ports themselves, and what can't be judged yet (a switch
// watched for less than a month) or is off by hand (shutdown), folded.

const DAY_MS = 86_400_000;

export function UnusedSwitchCard({ entry, now }: { entry: UnusedSwitch; now: Date }) {
  const watchedDays = daysBetween({ from: entry.watchedSince, to: now });
  const countsFrom = new Date(entry.watchedSince.getTime() + UNUSED_AFTER_DAYS * DAY_MS);
  const down = entry.state === "down" || entry.state === "unreachable";

  return (
    <article className="flex flex-col gap-3 rounded-lg bg-card p-4 ring-1 ring-border">
      {/*===== Switch =====*/}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h3 className="min-w-0 text-h4">
          <bdi dir="ltr">{entry.name}</bdi>
        </h3>
        {entry.polled && (
          <Badge variant={entry.unused.length > 0 ? "warning" : "success"}>
            {entry.unused.length > 0 ? <TriangleAlertIcon aria-hidden /> : <CircleCheckIcon aria-hidden />}
            {m.unused_count({ unused: entry.unused.length, total: entry.accessPorts })}
          </Badge>
        )}
      </div>

      {down && <p className="text-body-sm text-warning">{m.unused_down_note()}</p>}
      {!entry.polled && <p className="text-body-sm text-muted-foreground">{m.unused_not_polled()}</p>}

      {/*===== Unused =====*/}
      {entry.unused.length > 0 ? (
        <PortChips ports={entry.unused} now={now} label={m.unused_title()} />
      ) : (
        entry.polled && (
          <p className="text-body-sm text-muted-foreground">{m.unused_none({ days: UNUSED_AFTER_DAYS })}</p>
        )
      )}

      {/*===== Not Known Yet =====*/}
      {entry.waiting.length > 0 && (
        <details className="group rounded-lg bg-muted ring-1 ring-border">
          <summary className="flex min-h-11 cursor-pointer flex-col justify-center px-3 py-2 text-body-sm outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid">
            <span className="flex items-center gap-2">
              <HourglassIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              {m.unused_waiting({ days: watchedDays, count: entry.waiting.length })}
            </span>
            <span className="text-muted-foreground">
              {m.unused_waiting_from({ date: formatDate(countsFrom, { dateStyle: "medium" }) })}
            </span>
          </summary>
          <div className="px-3 pb-3">
            <PortChips
              ports={entry.waiting}
              now={now}
              label={m.unused_waiting({ days: watchedDays, count: entry.waiting.length })}
            />
          </div>
        </details>
      )}

      {/*===== Shut Down =====*/}
      {entry.shutdown.length > 0 && (
        <details className="group rounded-lg bg-muted ring-1 ring-border">
          <summary className="flex min-h-11 cursor-pointer items-center px-3 text-body-sm outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid">
            {m.unused_shutdown_title({ count: entry.shutdown.length })}
          </summary>
          <div className="px-3 pb-3">
            <PortChips
              ports={entry.shutdown}
              now={now}
              label={m.unused_shutdown_title({ count: entry.shutdown.length })}
            />
          </div>
        </details>
      )}
    </article>
  );
}
