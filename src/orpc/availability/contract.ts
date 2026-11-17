import { oc } from "@orpc/contract";
import { z } from "zod";

import { DEVICE_KINDS } from "#/lib/network-constants";
import { commonErrors } from "#/orpc/errors";
import { authErrors } from "#/orpc/middleware/auth/auth.errors";

/*===== Availability =====*/
// `/availability` (PLAN.md 8): how long each device was up over a month. The month is the reader's (Jalali in Persian,
// Gregorian in English), so the browser names its days and the server counts them.

/** A Tehran day, as ISO (`2026-11-16`). */
const daySchema = z.iso.date();

const deviceSchema = z.object({
  id: z.int(),
  name: z.string(),
  kind: z.enum(DEVICE_KINDS),
  buildingName: z.string().nullable(),
  /** The share of the watched time it was up, 0–1; null when none of the range was watched. */
  availability: z.number().nullable(),
  downMs: z.number(),
  outages: z.int(),
  longestMs: z.number(),
  /** Per day of the range, the same share; null for a day not watched (before it was added, or still to come). */
  daily: z.array(z.number().nullable()),
});

export type AvailabilityDevice = z.infer<typeof deviceSchema>;

const reportSchema = z.object({
  /** Device-time up across every device, 0–1; null when nothing was watched. */
  overall: z.number().nullable(),
  downMs: z.number(),
  outages: z.int(),
  devices: z.array(deviceSchema),
});

export type AvailabilityReport = z.infer<typeof reportSchema>;

/** The longest range one call counts: a month, in either calendar. */
export const MAX_RANGE_DAYS = 31;

export const availabilityRangeContract = oc
  .errors({ ...commonErrors, ...authErrors })
  .input(
    z.strictObject({ from: daySchema, to: daySchema }).refine(
      ({ from, to }) => {
        const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
        return days >= 1 && days <= MAX_RANGE_DAYS;
      },
      { message: "to must be 1 to 31 days after from" },
    ),
  )
  .output(reportSchema);

export const availabilityContract = { range: availabilityRangeContract };
