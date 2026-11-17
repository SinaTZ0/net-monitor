import { orpc } from "#/orpc/client";
import type { LoopWindowDays } from "#/orpc/loop/contract";

/*===== Loops Queries =====*/

/** A loop is urgent: while the page is open, a new one should show within this long. */
export const LOOP_REFRESH_MS = 15_000;

export const listQuery = (days: LoopWindowDays) =>
  orpc.loop.list.queryOptions({
    input: { days },
    staleTime: LOOP_REFRESH_MS,
    refetchInterval: LOOP_REFRESH_MS,
  });
