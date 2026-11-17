import { EventTypeLabel } from "#/components/shared/event-type/event-type";
import { eventActor, eventDetails } from "#/lib/event-text";
import { formatDate } from "#/lib/locale";
import type { DeviceDetail } from "#/orpc/device/contract";
import { m } from "#/paraglide/messages";

/*===== Recent Events =====*/
// The device's latest events, newest first. A monitor's own sign-ins come in bursts (a dozen "login, nmon from
// 127.0.0.1" in two minutes), which pushed everything else off the list; a run of the same event with the same words is
// one row, with how many times and from when to when.

type DeviceEvent = DeviceDetail["events"][number];

type Run = { first: DeviceEvent; last: DeviceEvent; count: number; words: string[] };

const dateTime = { dateStyle: "medium", timeStyle: "short" } as const;

/** Consecutive events of one type with the same actor and details, as runs. */
function runsOf(events: DeviceEvent[]): Run[] {
  const runs: Run[] = [];
  for (const event of events) {
    const words = [eventActor(event), eventDetails(event)].filter((text): text is string => Boolean(text));
    const previous = runs.at(-1);
    if (previous && previous.first.type === event.type && previous.words.join("\n") === words.join("\n")) {
      previous.last = event;
      previous.count += 1;
    } else {
      runs.push({ first: event, last: event, count: 1, words });
    }
  }
  return runs;
}

/** When a run happened: one moment, or the oldest to the newest (the date once, when both are the same day). */
function when(run: Run): string {
  const newest = formatDate(run.first.at, dateTime);
  // Within one minute the two ends read the same: one moment.
  if (formatDate(run.last.at, dateTime) === newest) return newest;
  const sameDay =
    formatDate(run.first.at, { dateStyle: "medium" }) === formatDate(run.last.at, { dateStyle: "medium" });
  const oldest = formatDate(run.last.at, sameDay ? { timeStyle: "short" } : dateTime);
  return m.device_events_span({ from: oldest, to: newest });
}

export function RecentEvents({ events }: { events: DeviceEvent[] }) {
  return (
    <ol className="flex flex-col overflow-hidden rounded-lg bg-card shadow-sm ring-1 ring-border">
      {runsOf(events).map((run) => (
        <li
          key={run.first.id}
          className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b px-4 py-2 text-body-sm last:border-b-0"
        >
          <EventTypeLabel type={run.first.type} className="text-foreground" />
          {run.count > 1 && (
            <span className="rounded-sm bg-muted px-1.5 text-caption font-medium tabular-nums">
              {m.device_events_times({ count: run.count })}
            </span>
          )}
          {run.words.map((text) => (
            <span key={text} className="text-muted-foreground">
              {text}
            </span>
          ))}
          <time dateTime={run.first.at.toISOString()} className="ms-auto text-caption text-muted-foreground">
            {when(run)}
          </time>
        </li>
      ))}
    </ol>
  );
}
