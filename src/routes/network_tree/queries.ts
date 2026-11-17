import { orpc } from "#/orpc/client";

/*===== Network Tree Queries =====*/

/** The tree changes with each hourly CDP read and with an admin's edit; a minute is fresh enough. */
export const networkTreeQuery = () => orpc.topology.tree.queryOptions({ staleTime: 60_000 });
