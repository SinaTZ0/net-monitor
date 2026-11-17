import { CalendarDaysIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { type KeyboardEvent, type Ref, useEffect, useRef, useState } from "react";

import { Button } from "#/components/primitive/button/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "#/components/primitive/popover/popover";
import { selectTriggerVariants } from "#/components/primitive/select/select.styles";
import { addDays, calendarMonth, monthTitle, tehranToday } from "#/lib/calendar-month";
import { formatDate, isoToDate } from "#/lib/locale";
import { cn } from "#/lib/utils";
import { m } from "#/paraglide/messages";
import { getLocale } from "#/paraglide/runtime";

/*===== Date Field =====*/
// One end of the log's date range. The browser's own date input writes "mm/dd/yyyy" in Gregorian whatever the page's
// language, which a Persian reader has to convert in their head; this one shows the day as every other date in the app
// does (`۲۶ آبان ۱۴۰۵`) and opens on a month of the reader's calendar. The days between the two ends are shaded, so the
// range can be seen while either end is picked.

/** The weekday a week starts on (`Date#getUTCDay`): Saturday in Iran, Sunday in the US. */
const WEEK_START: Record<string, number> = { fa: 6, en: 0 };

type Props = {
  id: string;
  value?: string;
  /** The other end of the range, for the shading between them. */
  other?: string;
  /** Which end this is: the earliest day `to` can be is `from`, and the reverse. */
  end: "from" | "to";
  onChange: (value: string | undefined) => void;
};

export function DateField({ id, value, other, end, onChange }: Props) {
  const [open, setOpen] = useState(false);
  // The calendar opens with its chosen (or latest) day focused, not its first button, so the arrow keys work at once.
  const focusDay = useRef<HTMLButtonElement>(null);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger id={id} className={cn(selectTriggerVariants(), "w-full")}>
        <span className={cn("truncate", !value && "text-muted-foreground")}>
          {value ? formatDate(isoToDate(value), { dateStyle: "medium" }) : m.events_date_any()}
        </span>
        <CalendarDaysIcon aria-hidden className="size-5 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto" initialFocus={focusDay}>
        <MonthPicker
          focusRef={focusDay}
          value={value}
          other={other}
          end={end}
          onPick={(day) => {
            onChange(day);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/*===== Month Picker =====*/

function MonthPicker({
  focusRef,
  value,
  other,
  end,
  onPick,
}: Omit<Props, "id" | "onChange"> & {
  focusRef: Ref<HTMLButtonElement>;
  onPick: (value: string | undefined) => void;
}) {
  const locale = getLocale();
  const rtl = locale === "fa";
  const weekStart = WEEK_START[locale] ?? 0;
  // The log's days are Tehran's (`event/repository.ts`), and it has nothing after today; an end can't pass the other.
  const today = tehranToday();
  const min = end === "to" ? other : undefined;
  const max = end === "from" && other && other < today ? other : today;
  const outOfRange = (day: string) => (min !== undefined && day < min) || day > max;

  const [focused, setFocused] = useState(value ?? max);
  const month = calendarMonth({ day: focused, locale });
  // Blank cells before the first day, so each day sits under its weekday, and after the last to fill the week.
  const lead = (isoToDate(month.first).getUTCDay() - weekStart + 7) % 7;
  const cells = [...Array.from({ length: lead }, () => null), ...month.days];
  while (cells.length % 7) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7));

  /*------ Keyboard ------*/
  // Arrow keys walk the days (left is later in a right-to-left page), Page Up and Down the months, keeping the day of
  // the month where it exists; the grid follows the focused day into another month. Days out of range stay focusable
  // (`aria-disabled`), so the walk never gets stuck on one.
  const grid = useRef<HTMLTableElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    grid.current?.querySelector<HTMLButtonElement>(`[data-day="${focused}"]`)?.focus();
  }, [focused]);

  const sameDayIn = (first: string) => {
    const days = calendarMonth({ day: first, locale }).days;
    return days[Math.min(month.days.indexOf(focused), days.length - 1)] ?? first;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step: Record<string, number> = {
      [rtl ? "ArrowLeft" : "ArrowRight"]: 1,
      [rtl ? "ArrowRight" : "ArrowLeft"]: -1,
      ArrowDown: 7,
      ArrowUp: -7,
    };
    let target: string | undefined;
    if (event.key in step) target = addDays(focused, step[event.key] ?? 0);
    else if (event.key === "PageDown") target = sameDayIn(month.next);
    else if (event.key === "PageUp") target = sameDayIn(month.previous);
    if (!target) return;
    event.preventDefault();
    moved.current = true;
    setFocused(target);
  };

  const weekdays = Array.from({ length: 7 }, (_, index) => {
    // 2026-11-01 was a Sunday: the week's first day is that many days after it.
    const day = isoToDate(addDays("2026-11-01", (weekStart + index) % 7));
    return { short: formatDate(day, { weekday: "narrow" }), long: formatDate(day, { weekday: "long" }) };
  });

  return (
    <div className="flex flex-col gap-2">
      {/*------ Month and Its Arrows ------*/}
      <div className="flex items-center justify-between gap-2">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={m.events_date_previous_month()}
          onClick={() => setFocused(month.previous)}
        >
          <ChevronLeftIcon className="rtl:rotate-180" />
        </Button>
        <PopoverTitle aria-live="polite">{monthTitle(month.first)}</PopoverTitle>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={m.events_date_next_month()}
          disabled={month.next > today}
          onClick={() => setFocused(month.next)}
        >
          <ChevronRightIcon className="rtl:rotate-180" />
        </Button>
      </div>

      {/*------ Days ------*/}
      <table ref={grid} className="border-separate border-spacing-y-0.5">
        <thead>
          <tr>
            {weekdays.map((weekday) => (
              <th
                key={weekday.long}
                abbr={weekday.long}
                scope="col"
                className="size-9 text-caption font-normal text-muted-foreground"
              >
                {weekday.short}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week.find(Boolean)}>
              {week.map((day, index) =>
                day ? (
                  <Day
                    key={day}
                    day={day}
                    number={formatDate(isoToDate(day), { day: "numeric" })}
                    selected={day === value}
                    otherEnd={day === other}
                    between={isBetween({ day, value, other })}
                    today={day === today}
                    disabled={outOfRange(day)}
                    tabbable={day === focused}
                    buttonRef={day === focused ? focusRef : undefined}
                    onFocus={() => setFocused(day)}
                    onKeyDown={onKeyDown}
                    onPick={() => onPick(day)}
                  />
                ) : (
                  // oxlint-disable-next-line react/no-array-index-key -- a blank cell has nothing else to be keyed by
                  <td key={index} aria-hidden />
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>

      {/*------ Shortcuts ------*/}
      <div className="flex justify-between gap-2 border-t pt-2">
        <Button variant="ghost" size="sm" disabled={outOfRange(today)} onClick={() => onPick(today)}>
          {m.events_date_today()}
        </Button>
        {value && (
          <Button variant="ghost" size="sm" onClick={() => onPick(undefined)}>
            {m.events_date_clear()}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Whether `day` lies strictly between this end and the other. */
function isBetween({ day, value, other }: { day: string; value?: string; other?: string }) {
  if (!value || !other) return false;
  const [low, high] = value < other ? [value, other] : [other, value];
  return day > low && day < high;
}

/*------ One Day ------*/
function Day({
  buttonRef,
  day,
  number,
  selected,
  otherEnd,
  between,
  today,
  disabled,
  tabbable,
  onFocus,
  onKeyDown,
  onPick,
}: {
  buttonRef?: Ref<HTMLButtonElement>;
  day: string;
  /** The day of the month, in the reader's digits. */
  number: string;
  selected: boolean;
  /** The range's other end: marked lighter, so this end is picked against it. */
  otherEnd: boolean;
  between: boolean;
  today: boolean;
  disabled: boolean;
  tabbable: boolean;
  onFocus: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
  onPick: () => void;
}) {
  return (
    <td className={cn("p-0", between && "bg-accent first:rounded-s-md last:rounded-e-md")}>
      <button
        ref={buttonRef}
        type="button"
        data-day={day}
        tabIndex={tabbable ? 0 : -1}
        aria-label={formatDate(isoToDate(day), { dateStyle: "full" })}
        aria-pressed={selected}
        aria-current={today ? "date" : undefined}
        aria-disabled={disabled || undefined}
        onFocus={onFocus}
        onKeyDown={onKeyDown}
        onClick={() => !disabled && onPick()}
        className={cn(
          "grid size-9 place-items-center rounded-md text-body-sm tabular-nums transition-colors",
          "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring focus-visible:outline-solid",
          selected
            ? "bg-primary font-semibold text-primary-foreground"
            : otherEnd
              ? "bg-primary/20 font-semibold"
              : "hover:bg-muted aria-disabled:hover:bg-transparent",
          today && !selected && "font-semibold text-brand-text ring-1 ring-primary/50",
          disabled && "cursor-not-allowed opacity-35",
        )}
      >
        {number}
      </button>
    </td>
  );
}
