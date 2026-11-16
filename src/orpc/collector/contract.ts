import { oc } from "@orpc/contract";
import { z } from "zod";

import { commonErrors } from "#/orpc/errors";
import { authErrors } from "#/orpc/middleware/auth/auth.errors";

/*===== Schemas =====*/
/** Whether the collector is running, for the "data is stale" banner (PLAN.md 3.1). */
export const collectorStatusSchema = z.object({
  /** Its last heartbeat; null when it has never run against this database. */
  lastHeartbeatAt: z.date().nullable(),
  /** No heartbeat for longer than `COLLECTOR_STALE_MS`, or none at all: states and traffic on the map are old. */
  stale: z.boolean(),
});

export type CollectorStatus = z.infer<typeof collectorStatusSchema>;

/*===== Procedures =====*/
export const collectorStatusContract = oc.errors({ ...commonErrors, ...authErrors }).output(collectorStatusSchema);

export const collectorContract = {
  status: collectorStatusContract,
};
