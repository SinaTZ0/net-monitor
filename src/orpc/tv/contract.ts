import { oc } from "@orpc/contract";
import { z } from "zod";

import { collectorStatusSchema } from "#/orpc/collector/contract";
import { commonErrors, errorDataSchema } from "#/orpc/errors";
import { mapSnapshotSchema } from "#/orpc/map/contract";

/*===== Schemas =====*/
/** Everything the wall screen shows: every building's map and whether the collector is running. */
const tvViewSchema = z.object({
  buildings: z.array(mapSnapshotSchema),
  collector: collectorStatusSchema,
});

export type TvView = z.infer<typeof tvViewSchema>;

/*===== Errors =====*/
// Not `authErrors`: the screen has no account to sign in with, only a link that is wrong or was revoked.
const tvErrors = {
  UNAUTHORIZED: { message: "Wrong or revoked TV link.", data: errorDataSchema },
};

/*===== Procedures =====*/
// Public, but only with the token from `TV_TOKEN`: the read-only key a wall screen keeps in its URL (PLAN.md 3.7, 8).
export const tvViewContract = oc
  .errors({ ...commonErrors, ...tvErrors })
  .input(z.strictObject({ token: z.string().max(200) }))
  .output(tvViewSchema);

export const tvContract = {
  view: tvViewContract,
};
