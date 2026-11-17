import { orpc } from "#/orpc/client";

/*===== Unused Ports Queries =====*/

/** Every switch's access ports by the month rule. It moves by days, so it is read again only every few minutes. */
export const unusedQuery = () => orpc.ports.unused.queryOptions({ staleTime: 5 * 60_000 });
