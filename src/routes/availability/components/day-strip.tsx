import { formatDate, formatNumber } from "#/lib/locale";
import { cn } from "#/lib/utils";
import type { AvailabilityDevice } from "#/orpc/availability/contract";
import { m } from "#/paraglide/messages";

/*===== Day Strip =====*/
// One cell per day of the month, coloured by that day's downtime. The table beside it carries the numbers; the strip
// shows when. Status colours with a legend (`DayLegend`) and a tooltip per day, and a summary for screen readers. The
// days run in the reading direction, the month's first at the start (the right, in Persian).

type Level = "full" | "some" | "long" | "none" | "ahead";

/** Under an hour down in a whole day is above 23/24 of it. */
const SOME_THRESHOLD = 23 / 24;

const levelOf = (share: number | null): Exclude<Level, "ahead"> =>
  share === null ? "none" : share >= 1 ? "full" : share >= SOME_THRESHOLD ? "some" : "long";

const RANK: Record<Level, number> = { ahead: 0, none: 1, full: 2, some: 3, long: 4 };

// `ahead` (a day still to come) is an empty outline: grey would say "not watched", and nothing has failed to be.
const LEVEL_CLASSES: Record<Level, string> = {
  full: "bg-success",
  some: "bg-warning",
  long: "bg-destructive",
  // A tint of the text colour, not `bg-muted`: on the dark card muted is nearly the card itself.
  none: "bg-foreground/10",
  ahead: "border border-dashed border-border",
};

const LEVEL_LABELS: Record<Level, () => string> = {
  full: m.availability_legend_full,
  some: m.availability_legend_some,
  long: m.availability_legend_long,
  none: m.availability_legend_none,
  ahead: m.availability_legend_ahead,
};

const percent = (share: number) =>
  formatNumber(share, { style: "percent", maximumFractionDigits: 2, roundingMode: "trunc" });

/** A day of the range in the reader's calendar, as an ISO Tehran day. */
const dayDate = (day: string, options: Intl.DateTimeFormatOptions) =>
  formatDate(new Date(`${day}T12:00:00Z`), { ...options, timeZone: "UTC" });

/*------ One Device ------*/
export function DayStrip({ days, daily, today }: { days: string[]; daily: (number | null)[]; today: string }) {
  const watched = daily.filter((share) => share !== null).length;
  const full = daily.filter((share) => share === 1).length;
  return (
    // `relative`: the screen-reader summary is positioned absolutely, and against the page it would sit outside the
    // table's scroll box and widen the page on a phone.
    <div className="relative flex gap-0.5">
      <span className="sr-only">
        {m.availability_days_summary({ full: formatNumber(full), watched: formatNumber(watched) })}
      </span>
      {days.map((day, index) => {
        const share = daily[index] ?? null;
        const level = day > today ? "ahead" : levelOf(share);
        return (
          <span
            key={day}
            aria-hidden
            title={m.availability_day({
              day: dayDate(day, { day: "numeric", month: "long" }),
              value: share === null ? m.availability_not_watched() : percent(share),
            })}
            className={cn("h-6 w-2.5 shrink-0 rounded-xs", LEVEL_CLASSES[level])}
          />
        );
      })}
    </div>
  );
}

/*===== Month at a Glance =====*/
// The whole network as one calendar row: each day takes the worst colour any device had that day and says how many
// went down, so the bad days stand out before any device does. The day numbers run under it.

/** Per day: the worst level across the devices, and how many lost any time that day. */
function networkDays({ days, devices, today }: { days: string[]; devices: AvailabilityDevice[]; today: string }) {
  return days.map((day, index) => {
    if (day > today) return { day, level: "ahead" as Level, down: 0 };
    let level: Level = "none";
    let down = 0;
    for (const device of devices) {
      const dayLevel = levelOf(device.daily[index] ?? null);
      if (RANK[dayLevel] > RANK[level]) level = dayLevel;
      if (dayLevel === "some" || dayLevel === "long") down += 1;
    }
    return { day, level, down };
  });
}

export function MonthGlance({
  days,
  devices,
  today,
}: {
  days: string[];
  devices: AvailabilityDevice[];
  today: string;
}) {
  const cells = networkDays({ days, devices, today });
  return (
    <ol className="grid auto-cols-fr grid-flow-col gap-0.5 sm:gap-1">
      {cells.map(({ day, level, down }, index) => {
        const date = dayDate(day, { day: "numeric", month: "long" });
        const label =
          level === "ahead"
            ? m.availability_day({ day: date, value: m.availability_legend_ahead() })
            : level === "none"
              ? m.availability_day({ day: date, value: m.availability_not_watched() })
              : down === 0
                ? m.availability_glance_clear({ day: date })
                : m.availability_glance_down({ day: date, count: down });
        return (
          <li key={day} title={label} className="flex min-w-0 flex-col items-center gap-1">
            <span className="sr-only">{label}</span>
            <span
              aria-hidden
              className={cn(
                "grid h-10 w-full place-items-center rounded-sm text-caption font-semibold text-background tabular-nums sm:h-12",
                LEVEL_CLASSES[level],
                level === "full" && "opacity-70",
                day === today && "ring-2 ring-primary ring-offset-2 ring-offset-background",
              )}
            >
              {down > 0 && formatNumber(down)}
            </span>
            <span
              aria-hidden
              className={cn(
                "text-caption text-muted-foreground tabular-nums",
                // A phone has about 11px a day: only the 1st and every 5th keep their number.
                index > 0 && (index + 1) % 5 !== 0 && "max-sm:invisible",
                day === today && "font-semibold text-foreground",
              )}
            >
              {/* The days are the reader's month from its first, so the position is the day's number. */}
              {formatNumber(index + 1)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** What the strip's colours mean; `ahead` only while the month is still running. */
export function DayLegend({ ahead }: { ahead: boolean }) {
  const levels: Level[] = ahead ? ["full", "some", "long", "none", "ahead"] : ["full", "some", "long", "none"];
  return (
    <ul className="flex flex-wrap items-center gap-x-5 gap-y-2 text-caption text-muted-foreground">
      {levels.map((level) => (
        <li key={level} className="flex items-center gap-1.5">
          <span aria-hidden className={cn("h-3 w-2 rounded-xs", LEVEL_CLASSES[level])} />
          {LEVEL_LABELS[level]()}
        </li>
      ))}
    </ul>
  );
}

export { percent as formatShare };
