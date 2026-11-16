import { formatDate, formatNumber } from "#/lib/locale";
import { m } from "#/paraglide/messages";

/*===== Day Strip =====*/
// One cell per day of the month, coloured by that day's downtime. The table beside it carries the numbers; the strip
// shows when. Status colours with a legend (`DayLegend`) and a tooltip per day, and a summary for screen readers. The
// days run in the reading direction, the month's first at the start (the right, in Persian).

type Level = "full" | "some" | "long" | "none";

/** Under an hour down in a whole day is above 23/24 of it. */
const SOME_THRESHOLD = 23 / 24;

const levelOf = (share: number | null): Level =>
  share === null ? "none" : share >= 1 ? "full" : share >= SOME_THRESHOLD ? "some" : "long";

const LEVEL_CLASSES: Record<Level, string> = {
  full: "bg-success",
  some: "bg-warning",
  long: "bg-destructive",
  none: "bg-muted",
};

const LEVEL_LABELS: Record<Level, () => string> = {
  full: m.availability_legend_full,
  some: m.availability_legend_some,
  long: m.availability_legend_long,
  none: m.availability_legend_none,
};

const percent = (share: number) =>
  formatNumber(share, { style: "percent", maximumFractionDigits: 2, roundingMode: "trunc" });

export function DayStrip({ days, daily }: { days: string[]; daily: (number | null)[] }) {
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
        const date = formatDate(new Date(`${day}T12:00:00Z`), { day: "numeric", month: "long", timeZone: "UTC" });
        return (
          <span
            key={day}
            aria-hidden
            title={m.availability_day({
              day: date,
              value: share === null ? m.availability_not_watched() : percent(share),
            })}
            className={`h-5 w-2 shrink-0 rounded-xs ${LEVEL_CLASSES[levelOf(share)]}`}
          />
        );
      })}
    </div>
  );
}

/** What the strip's colours mean. */
export function DayLegend() {
  return (
    <ul className="flex flex-wrap items-center gap-x-5 gap-y-2 text-caption text-muted-foreground">
      {(["full", "some", "long", "none"] as const).map((level) => (
        <li key={level} className="flex items-center gap-1.5">
          <span aria-hidden className={`h-3 w-2 rounded-xs ${LEVEL_CLASSES[level]}`} />
          {LEVEL_LABELS[level]()}
        </li>
      ))}
    </ul>
  );
}

export { percent as formatShare };
