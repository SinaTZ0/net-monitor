import { z } from "zod";

/*===== Hub Finder Search =====*/
// The building filter lives in the address (docs/frontend/search-params.md), so a shared link opens the same list.

export const hubSearchSchema = z.object({
  /** Only this building's switches; absent means every building. */
  building: z.coerce.number().int().positive().optional().catch(undefined),
});

export type HubSearch = z.infer<typeof hubSearchSchema>;
