import { z } from "zod";

import { EVENT_TYPES } from "#/lib/network-constants";
import type { EventFilters } from "#/orpc/event/contract";

/*===== Audit Log Search =====*/
// Every filter of `/events` and the page's cursor, so a filtered view can be shared and reloaded
// (docs/frontend/search-params.md). All optional: absent means "any".

export const eventsSearchSchema = z.object({
  type: z.enum(EVENT_TYPES).optional().catch(undefined),
  device: z.int().positive().optional().catch(undefined),
  user: z.string().trim().max(64).optional().catch(undefined),
  ip: z
    .string()
    .trim()
    .regex(/^[\d.]{1,15}$/)
    .optional()
    .catch(undefined),
  from: z.iso.date().optional().catch(undefined),
  to: z.iso.date().optional().catch(undefined),
  /** Leave out the monitor's own logins and changes. */
  hideSystem: z.boolean().optional().catch(undefined),
  /** The page that starts below this event's ID; absent is the newest page. */
  before: z.int().positive().optional().catch(undefined),
});

export type EventsSearch = z.infer<typeof eventsSearchSchema>;

/** The search as the API's filters: the same names, but the device is `deviceId`, and no cursor. */
export function toFilters(search: EventsSearch): EventFilters {
  return {
    type: search.type,
    deviceId: search.device,
    user: search.user || undefined,
    ip: search.ip || undefined,
    from: search.from,
    to: search.to,
    hideSystem: search.hideSystem,
  };
}
