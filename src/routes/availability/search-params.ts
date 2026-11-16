import { z } from "zod";

/*===== Availability Search =====*/
// The month shown (docs/frontend/search-params.md), as any one of its days: a month's first day differs between the
// Jalali and Gregorian calendars, so the page shows the reader's month holding that day.

export const availabilitySearchSchema = z.object({
  /** A Tehran day (`2026-11-16`) in the month shown; this month when absent. */
  month: z.iso.date().optional().catch(undefined),
});

export type AvailabilitySearch = z.infer<typeof availabilitySearchSchema>;
