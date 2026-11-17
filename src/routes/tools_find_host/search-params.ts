import { z } from "zod";

import { HOST_QUERY_MAX_LENGTH } from "#/orpc/host/contract";

/*===== Find a Host Search =====*/
// The query lives in the address (docs/frontend/search-params.md), so a reload keeps the answer and a link shares it.

export const hostSearchSchema = z.object({
  /** What was typed: a MAC, a part of one, or an IP; absent before the first search. */
  q: z.string().max(HOST_QUERY_MAX_LENGTH).optional().catch(undefined),
});

export type HostSearch = z.infer<typeof hostSearchSchema>;
