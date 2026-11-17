import { orpc } from "#/orpc/client";

/*===== Hub Finder Queries =====*/

/** While a read someone asked for runs, the list is asked for this often, so each switch's result shows as it lands. */
export const READING_INTERVAL_MS = 2_000;

/**
 * The switches and the ports with more than one MAC. The half-hourly round changes it, so it is read again every
 * minute while the page is open.
 */
export const listQuery = () =>
  orpc.hub.list.queryOptions({
    staleTime: 30_000,
    refetchInterval: (query) =>
      query.state.data?.switches.some((entry) => entry.reading) ? READING_INTERVAL_MS : 60_000,
  });
