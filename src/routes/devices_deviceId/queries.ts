import type { TrafficRange } from "#/lib/traffic";
import { orpc } from "#/orpc/client";

/*===== Device Page Queries =====*/
// The slow poll refreshes most ports every 5 minutes, the map's ports every 30 s: a 30 s refetch keeps both current.
const LIVE = { staleTime: 15_000, refetchInterval: 30_000 };

export const deviceDetailQuery = (deviceId: number) =>
  orpc.device.detail.queryOptions({ input: { deviceId }, ...LIVE });

export const portSeriesQuery = ({ interfaceId, range }: { interfaceId: number; range: TrafficRange }) =>
  orpc.traffic.port.queryOptions({ input: { interfaceId, range }, ...LIVE });

/** What the set-up uses (the monitor's address, NTP, SNMP, its account): Fix needs it; admins only. */
export const setupSettingsQuery = () => orpc.setup.settings.queryOptions();
