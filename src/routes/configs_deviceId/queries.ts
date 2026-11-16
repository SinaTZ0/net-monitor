import { orpc } from "#/orpc/client";

/*===== Config Page Queries =====*/
// A change's fetch runs about 90 s after it: the list is read again every 30 s while the page is open.

export const configOverviewQuery = ({ deviceId, eventId }: { deviceId: number; eventId?: number }) =>
  orpc.config.overview.queryOptions({ input: { deviceId, eventId }, staleTime: 15_000, refetchInterval: 30_000 });

/** A version's text never changes, so a diff is read once. */
export const configDiffQuery = (input: {
  deviceId: number;
  to: number;
  from?: number | "startup";
  full: boolean;
  reveal: boolean;
}) => orpc.config.diff.queryOptions({ input, staleTime: Infinity });
