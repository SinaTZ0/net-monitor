import { orpc } from "#/orpc/client";
import type { ErrorWindow } from "#/orpc/ports/contract";

/*===== Error Ports Queries =====*/

/** The ports with errors in the window. New errors land with every poll, so it is read again every minute. */
export const errorsQuery = (window: ErrorWindow) =>
  orpc.ports.errors.queryOptions({ input: { window }, staleTime: 30_000, refetchInterval: 60_000 });
