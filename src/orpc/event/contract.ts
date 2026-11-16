import { oc } from "@orpc/contract";
import { z } from "zod";

import { EVENT_TYPES } from "#/lib/network-constants";
import { commonErrors } from "#/orpc/errors";
import { authErrors } from "#/orpc/middleware/auth/auth.errors";

/*===== Audit Log =====*/
// `/events` (PLAN.md 3.7): everything that happened, newest first, filtered by type, device, user, source address and
// date. Read-only: the app never deletes an event (PLAN.md 8); only retention does, after two years.

const isoDay = z.iso.date();

/** The filters `/events` sends; every one optional. Days are Tehran calendar days, both ends included. */
export const eventFiltersSchema = z.strictObject({
  type: z.enum(EVENT_TYPES).optional(),
  deviceId: z.int().positive().optional(),
  /** Part of the switch account's name, any case. */
  user: z.string().trim().max(64).optional(),
  /** The address a login or change came from, whole or its start (`192.168.94.`). */
  ip: z
    .string()
    .trim()
    .regex(/^[\d.]{1,15}$/)
    .optional(),
  from: isoDay.optional(),
  to: isoDay.optional(),
  /** Leave out the monitor's own logins and changes. */
  hideSystem: z.boolean().optional(),
});

export type EventFilters = z.infer<typeof eventFiltersSchema>;

const eventRowSchema = z.object({
  id: z.int(),
  at: z.date(),
  type: z.enum(EVENT_TYPES),
  device: z.object({ id: z.int(), name: z.string() }).nullable(),
  /** The syslog sender, for an event from an address that isn't a known device. */
  sourceIp: z.string().nullable(),
  actorUser: z.string().nullable(),
  actorIp: z.string().nullable(),
  data: z.record(z.string(), z.unknown()),
  isSystem: z.boolean(),
});

export type EventRow = z.infer<typeof eventRowSchema>;

/** A page of the log is this long; the next one starts below the last row's ID. */
export const EVENT_PAGE_SIZE = 50;
/** An export holds at most this many rows: a filtered range, not the whole two years. */
export const EVENT_EXPORT_LIMIT = 10_000;

export const eventListContract = oc
  .errors({ ...commonErrors, ...authErrors })
  .input(eventFiltersSchema.extend({ before: z.int().positive().optional() }))
  .output(z.object({ events: z.array(eventRowSchema), nextBefore: z.int().nullable() }));

/** The rows of a CSV export, newest first; `truncated` when the filters matched more than `EVENT_EXPORT_LIMIT`. */
export const eventExportContract = oc
  .errors({ ...commonErrors, ...authErrors })
  .input(eventFiltersSchema)
  .output(z.object({ events: z.array(eventRowSchema), truncated: z.boolean() }));

export const eventContract = {
  list: eventListContract,
  export: eventExportContract,
};
