import { z } from "zod";

/*===== Jack Finder Search =====*/
// The hunt lives in the address (docs/frontend/search-params.md), so a phone that locked its screen, or a reload, comes
// back to the same hunt.

const id = z.coerce.number().int().positive().optional().catch(undefined);

export const jackSearchSchema = z.object({
  building: id,
  /** A floor (area) of the building; absent means the whole building. */
  floor: id,
  /** When the hunt started, server time in milliseconds; absent while picking the place. */
  since: z.coerce.number().int().positive().optional().catch(undefined),
});

export type JackSearch = z.infer<typeof jackSearchSchema>;
