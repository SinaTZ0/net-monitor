import { orpc } from "#/orpc/client";

/*===== Live Queries =====*/
// The map's data changes every ping round, so its pages poll (PLAN.md 2 → Live updates: `refetchInterval` 10 s)
// instead of waiting out the default 5-minute `staleTime`.

/** One collector ping round. */
export const LIVE_REFETCH_MS = 10_000;

const live = { refetchInterval: LIVE_REFETCH_MS, staleTime: LIVE_REFETCH_MS / 2 };

export const collectorStatusQuery = () => orpc.collector.status.queryOptions(live);

export const campusQuery = () => orpc.map.campus.queryOptions(live);

export const mapSnapshotQuery = (buildingId: number) =>
  orpc.map.snapshot.queryOptions({ input: { buildingId }, ...live });
