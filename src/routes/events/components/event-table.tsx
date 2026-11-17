import { Link } from "@tanstack/react-router";

import { EventTypeLabel } from "#/components/shared/event-type/event-type";
import { dayTitle } from "#/lib/calendar-month";
import { eventActor, eventCommands, eventDetails } from "#/lib/event-text";
import { formatDate } from "#/lib/locale";
import type { EventRow } from "#/orpc/event/contract";
import { m } from "#/paraglide/messages";

/*===== Event Table =====*/
// One row per event: when, which device, what, who, and the details that matter for its type. A configuration
// change's commands fold out under its row, in the switch's own left-to-right text, and an admin gets a link to its
// diff in the config archive.
//
// The rows are grouped by day under a heading row («امروز», «دیروز», or the date in full), so each row needs only its
// time and a day's activity reads as one block. Days are the app's time zone's, as every date on the page.

const time = { timeStyle: "medium" } as const;
const dayKey = (at: Date) => formatDate(at, { dateStyle: "short" });
const DAY_MS = 86_400_000;

/** A day's heading: today and yesterday by name, older days as the weekday and date. */
function dayLabel(at: Date, now: number): string {
  const key = dayKey(at);
  if (key === dayKey(new Date(now))) return m.events_day_today();
  if (key === dayKey(new Date(now - DAY_MS))) return m.events_day_yesterday();
  return dayTitle(at);
}

/** The events in runs of one day each, newest day first (the order they came in). */
function byDay(events: EventRow[]): { key: string; events: EventRow[] }[] {
  const days: { key: string; events: EventRow[] }[] = [];
  for (const row of events) {
    const key = dayKey(row.at);
    if (days.at(-1)?.key === key) days.at(-1)!.events.push(row);
    else days.push({ key, events: [row] });
  }
  return days;
}

export function EventTable({
  events,
  isAdmin,
  now,
}: {
  events: EventRow[];
  isAdmin: boolean;
  /** When the list was read, for which day is today. */
  now: number;
}) {
  return (
    <div className="relative overflow-x-auto rounded-lg bg-card shadow-sm ring-1 ring-border">
      <table className="w-full min-w-3xl text-body-sm">
        <caption className="sr-only">{m.events_title()}</caption>
        <thead className="bg-muted text-start text-kicker text-muted-foreground ltr:tracking-wider ltr:uppercase">
          <tr>
            <th scope="col" className="px-4 py-2 text-start font-medium">
              {m.events_col_time()}
            </th>
            <th scope="col" className="px-4 py-2 text-start font-medium">
              {m.events_col_device()}
            </th>
            <th scope="col" className="px-4 py-2 text-start font-medium">
              {m.events_col_type()}
            </th>
            <th scope="col" className="px-4 py-2 text-start font-medium">
              {m.events_col_actor()}
            </th>
            <th scope="col" className="px-4 py-2 text-start font-medium">
              {m.events_col_details()}
            </th>
          </tr>
        </thead>
        {byDay(events).map((day) => (
          <tbody key={day.key}>
            {/*------ Day ------*/}
            <tr className="border-t bg-muted/60">
              <th
                scope="colgroup"
                colSpan={5}
                className="px-4 py-1.5 text-start text-body-sm font-semibold text-foreground"
              >
                {dayLabel(day.events[0].at, now)}
                <span className="ms-3 text-caption font-normal text-muted-foreground">
                  {m.events_day_count({ count: day.events.length })}
                </span>
              </th>
            </tr>
            {day.events.map((row) => {
              const commands = eventCommands(row);
              const details = eventDetails(row);
              const actor = eventActor(row);
              return (
                <tr key={row.id} className="border-t align-top">
                  <td className="px-4 py-2 whitespace-nowrap text-muted-foreground tabular-nums">
                    <time dateTime={row.at.toISOString()}>{formatDate(row.at, time)}</time>
                  </td>
                  <td className="px-4 py-2 whitespace-nowrap">
                    {row.device ? (
                      <Link
                        to="/devices/$deviceId"
                        params={{ deviceId: String(row.device.id) }}
                        className="rounded-sm text-foreground underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
                      >
                        {row.device.name}
                      </Link>
                    ) : row.sourceIp ? (
                      <span className="text-muted-foreground">{m.events_unknown_sender({ ip: row.sourceIp })}</span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-4 py-2 whitespace-nowrap">
                    <EventTypeLabel type={row.type} />
                  </td>
                  <td className="px-4 py-2 whitespace-nowrap">
                    {actor}
                    {row.isSystem && (
                      <span className="ms-2 text-caption text-muted-foreground">{m.events_system()}</span>
                    )}
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">
                    {commands.length > 0 ? (
                      <details>
                        <summary className="w-fit cursor-pointer rounded-sm outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid">
                          {details}
                        </summary>
                        <pre
                          dir="ltr"
                          className="mt-2 rounded-sm bg-muted p-2 text-start font-mono text-caption whitespace-pre-wrap text-foreground"
                        >
                          {commands.join("\n")}
                        </pre>
                      </details>
                    ) : (
                      details
                    )}
                    {isAdmin && (row.type === "config_changed" || row.type === "config_unsaved") && row.device && (
                      <Link
                        to="/configs/$deviceId"
                        params={{ deviceId: String(row.device.id) }}
                        search={row.type === "config_unsaved" ? { from: "startup" } : { event: row.id }}
                        className="mt-1 block w-fit rounded-sm text-brand-text underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
                      >
                        {m.events_view_diff()}
                      </Link>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}
