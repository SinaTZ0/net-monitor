import { orpc } from "#/orpc/client";

/*===== Jack Finder Queries =====*/

/** How often a running hunt asks for new port changes. */
export const WATCH_INTERVAL_MS = 2_000;

/** Buildings and floors change rarely. */
export const placesQuery = () => orpc.jack.places.queryOptions({ staleTime: 5 * 60_000 });

/** The scope's switches and their port settings: read once per hunt, again after a minute. */
export const scopeQuery = (input: { buildingId: number; areaId?: number }) =>
  orpc.jack.scope.queryOptions({ input, staleTime: 60_000 });

/** The hunt's port changes, polled while the page is open and visible. */
export const watchQuery = (input: { buildingId: number; areaId?: number; since: number }) =>
  orpc.jack.watch.queryOptions({
    input: { buildingId: input.buildingId, areaId: input.areaId, since: new Date(input.since) },
    staleTime: WATCH_INTERVAL_MS / 2,
    refetchInterval: (query) => (query.state.data?.ended ? false : WATCH_INTERVAL_MS),
  });
