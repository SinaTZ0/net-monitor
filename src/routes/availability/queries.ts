import { calendarMonth, tehranToday } from "#/lib/calendar-month";
import { orpc } from "#/orpc/client";
import { getLocale } from "#/paraglide/runtime";

/*===== Availability Queries =====*/

/** The reader's month holding `day` (this month when absent), never one still to come. */
export function shownMonth(day: string | undefined) {
  const today = tehranToday();
  return calendarMonth({ day: day && day <= today ? day : today, locale: getLocale() });
}

/** A past month never changes; the current one is read again every few minutes while open. */
export const availabilityQuery = ({ from, to }: { from: string; to: string }) =>
  orpc.availability.range.queryOptions({
    input: { from, to },
    staleTime: 60_000,
    refetchInterval: to > tehranToday() ? 5 * 60_000 : false,
  });
