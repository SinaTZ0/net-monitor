import { APP_TIME_ZONE, formatDate, formatDateParts, isoToDate } from "#/lib/locale";
import { m } from "#/paraglide/messages";

/*===== Calendar Months =====*/
// Browser-safe: a month as the reader counts it, in Tehran. Persian readers count Jalali months (Aban runs from
// 23 October to 21 November), English readers Gregorian ones, so a month's days come from `Intl` in the reader's
// locale instead of from date arithmetic. A day is its Tehran date as ISO (`2026-11-16`), which is what the server
// takes.

const DAY_MS = 86_400_000;

/** The ISO day `days` after `day` (before, when negative). */
export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Today in Tehran, as an ISO day. */
export function tehranToday(now: Date = new Date()): string {
  // `en-CA` writes dates as YYYY-MM-DD in the Gregorian calendar.
  return new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE }).format(now);
}

const monthKeys = new Map<string, Intl.DateTimeFormat>();

/** Which month (year and month in the locale's calendar) an ISO day falls in. */
function monthKey({ day, locale }: { day: string; locale: string }): string {
  let format = monthKeys.get(locale);
  if (!format) {
    // UTC on the day's own date: the ISO day is already Tehran's.
    format = new Intl.DateTimeFormat(locale, { timeZone: "UTC", year: "numeric", month: "numeric" });
    monthKeys.set(locale, format);
  }
  return format.format(new Date(`${day}T12:00:00Z`));
}

export type CalendarMonth = {
  /** Its first day. */
  first: string;
  /** The first day of the month after it, the end of the range. */
  next: string;
  /** The first day of the month before it. */
  previous: string;
  /** Every day in it, in order. */
  days: string[];
};

/** The month of the locale's calendar that holds `day`. */
export function calendarMonth({ day, locale }: { day: string; locale: string }): CalendarMonth {
  const key = monthKey({ day, locale });
  let first = day;
  while (monthKey({ day: addDays(first, -1), locale }) === key) first = addDays(first, -1);
  const days = [first];
  while (monthKey({ day: addDays(days.at(-1)!, 1), locale }) === key) days.push(addDays(days.at(-1)!, 1));
  const next = addDays(days.at(-1)!, 1);

  let previous = addDays(first, -1);
  const previousKey = monthKey({ day: previous, locale });
  while (monthKey({ day: addDays(previous, -1), locale }) === previousKey) previous = addDays(previous, -1);
  return { first, next, previous, days };
}

/**
 * A month's name and year in the reader's calendar, from its first day: «آبان ۱۴۰۵», "November 2026". Not `formatDate`
 * with `{ month, year }`: its Persian pattern puts the year first («۱۴۰۵ آبان»), where people write the month first.
 */
export function monthTitle(first: string): string {
  const { month, year } = formatDateParts(isoToDate(first));
  return m.calendar_month_title({ month, year });
}

/**
 * A day in full, weekday first: «سه‌شنبه ۱۹ آبان ۱۴۰۵», "Tuesday, November 10, 2026". `Intl`'s own `dateStyle: "full"`
 * writes Persian as «۱۴۰۵ آبان ۱۹, سه‌شنبه», year first and with a Latin comma, so the parts are put in order by a
 * message, as `monthTitle` does.
 */
export function dayTitle(date: Date): string {
  const { day, month, year } = formatDateParts(date);
  return m.calendar_day_title({ weekday: formatDate(date, { weekday: "long" }), day, month, year });
}
