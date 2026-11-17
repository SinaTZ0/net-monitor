import { z } from "zod";

import { ERROR_WINDOW_KEYS } from "#/orpc/ports/contract";

/*===== Error Ports Search =====*/
// The window and the building filter live in the address (docs/frontend/search-params.md), so a shared link opens the
// same list.

export const errorsSearchSchema = z.object({
  /** How far back to look; absent means the last 24 hours. */
  window: z.enum(ERROR_WINDOW_KEYS).optional().catch(undefined),
  /** Only this building's switches; absent means every building. */
  building: z.coerce.number().int().positive().optional().catch(undefined),
});

export type ErrorsSearch = z.infer<typeof errorsSearchSchema>;
