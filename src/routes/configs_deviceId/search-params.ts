import { z } from "zod";

/*===== Config Page Search =====*/
// Which versions are compared and how, so a link (the change notification's) opens the same diff
// (docs/frontend/search-params.md). All optional.

export const configSearchSchema = z.object({
  /** The newer version shown; the one holding `event`, else the latest, when absent. */
  to: z.int().positive().optional().catch(undefined),
  /** The older side; the version before `to` when absent, or the saved startup-config (the unsaved-changes link). */
  from: z
    .union([z.int().positive(), z.literal("startup")])
    .optional()
    .catch(undefined),
  /** A configuration-change event (the notification's link): its version is shown. */
  event: z.int().positive().optional().catch(undefined),
  /** Every line, not only the changes and the lines around them. */
  full: z.boolean().optional().catch(undefined),
});

export type ConfigSearch = z.infer<typeof configSearchSchema>;
