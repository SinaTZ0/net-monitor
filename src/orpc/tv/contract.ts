import { oc } from "@orpc/contract";
import { z } from "zod";

import { EVENT_TYPES } from "#/lib/network-constants";
import { collectorStatusSchema } from "#/orpc/collector/contract";
import { commonErrors } from "#/orpc/errors";
import { mapSnapshotSchema } from "#/orpc/map/contract";
import { authErrors } from "#/orpc/middleware/auth/auth.errors";

/*===== Schemas =====*/
/**
 * The traffic through the cores over the last hour (down away from the core, up toward it, in bits per second), one
 * point per bucket, oldest first. A bucket with no sample is left out.
 */
const throughputSchema = z.object({
  bucketSeconds: z.int(),
  points: z.array(z.object({ t: z.date(), down: z.number(), up: z.number() })),
});

export type Throughput = z.infer<typeof throughputSchema>;

/** One line of the screen's event feed: what, on which device, by whom; nothing the audit log alone should show. */
const tvEventSchema = z.object({
  id: z.int(),
  at: z.date(),
  type: z.enum(EVENT_TYPES),
  deviceName: z.string().nullable(),
  actorUser: z.string().nullable(),
});

export type TvEvent = z.infer<typeof tvEventSchema>;

/** Everything the wall screen shows: every building's map, whether the collector is running, and the live feeds. */
const tvViewSchema = z.object({
  buildings: z.array(mapSnapshotSchema),
  collector: collectorStatusSchema,
  throughput: throughputSchema,
  /** Newest first. */
  events: z.array(tvEventSchema),
  /** When a device last went down or out of reach; null when none ever did. */
  lastOutageAt: z.date().nullable(),
});

export type TvView = z.infer<typeof tvViewSchema>;

/*===== Procedures =====*/
// Any signed-in user: the wall screen is a page of the app like the map (PLAN.md 3.7).
export const tvViewContract = oc.errors({ ...commonErrors, ...authErrors }).output(tvViewSchema);

export const tvContract = {
  view: tvViewContract,
};
