import { orpc } from "#/orpc/client";
import type { ConflictWindowDays } from "#/orpc/conflict/contract";

/*===== IP Conflicts Queries =====*/

/** While an ARP read someone asked for runs, the list is asked for this often, so its result shows as it lands. */
export const READING_INTERVAL_MS = 2_000;
/** Otherwise every minute: the cores are read every 5 minutes, and a conflict going on should show soon. */
export const REFRESH_MS = 60_000;

export const listQuery = (days: ConflictWindowDays) =>
  orpc.conflict.list.queryOptions({
    input: { days },
    staleTime: 30_000,
    refetchInterval: (query) => (query.state.data?.arp.reading ? READING_INTERVAL_MS : REFRESH_MS),
  });
