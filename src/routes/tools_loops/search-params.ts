import { z } from "zod";

/*===== Loops Search =====*/
// The period lives in the address (docs/frontend/search-params.md), so a shared link opens the same list.

export const loopSearchSchema = z.object({
  /** The last 24 hours (1, the default) or the last 7 days. */
  days: z.coerce
    .number()
    .pipe(z.union([z.literal(1), z.literal(7)]))
    .optional()
    .catch(undefined),
});

export type LoopSearch = z.infer<typeof loopSearchSchema>;
