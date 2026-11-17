import type { TrafficRange } from "#/lib/traffic";
import { orpc } from "#/orpc/client";

/*===== Building Map Queries =====*/

/** A link's chart: a fresh fast-poll sample every 30 s, so a minute-old chart is current enough. */
export const linkSeriesQuery = ({ linkId, range }: { linkId: number; range: TrafficRange }) =>
  orpc.traffic.link.queryOptions({ input: { linkId, range }, staleTime: 30_000, refetchInterval: 30_000 });

/** Every device with its building: arrange mode's devices panel lists those that can come onto this map. */
export const allDevicesQuery = () => orpc.device.all.queryOptions();
