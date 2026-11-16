import { z } from "zod";

/*===== Building Map Search =====*/
// The map's filters and the open device, so a link shows the same view (docs/frontend/search-params.md).

export const mapSearchDefaults = { aps: true, problems: false } as const;

export const mapSearchSchema = z.object({
  /** Draw the access points. */
  aps: z.boolean().default(mapSearchDefaults.aps).catch(mapSearchDefaults.aps),
  /** Fade what is up, so problems stand out. */
  problems: z.boolean().default(mapSearchDefaults.problems).catch(mapSearchDefaults.problems),
  /** The device whose sheet is open. */
  device: z.int().positive().optional().catch(undefined),
});
