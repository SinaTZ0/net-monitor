import { orpc } from "#/orpc/client";

/*===== Find a Host Queries =====*/

/** While a read someone asked for runs, the answer is asked for this often, so the fresh one shows as it lands. */
export const READING_INTERVAL_MS = 2_000;

/**
 * The answer for what was typed (empty: none yet, but the read status still comes back). Reads land every few
 * minutes, so it is asked for again each minute while the page is open, and every 2 s while a read is running.
 */
export const findQuery = (q: string) =>
  orpc.host.find.queryOptions({
    input: { q },
    staleTime: 30_000,
    refetchInterval: (query) => {
      const data = query.state.data;
      const reading = data?.arp.reading || data?.matches.some((match) => match.places.some((place) => place.reading));
      return reading ? READING_INTERVAL_MS : 60_000;
    },
  });
