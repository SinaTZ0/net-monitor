import { z } from "zod";

import { TRAFFIC_RANGES } from "#/lib/traffic";

/*===== Device Page Search =====*/
// The charted port and its range, so a link to the page shows the same chart (docs/frontend/search-params.md), and
// whether Fix is open (the devices list's Fix links straight to it).

export const deviceSearchDefaults = { range: "1h" } as const;

export const deviceSearchSchema = z.object({
  /** The interface whose traffic is charted; the uplink when absent. */
  port: z.int().positive().optional().catch(undefined),
  fix: z.boolean().optional().catch(undefined),
  range: z.enum(TRAFFIC_RANGES).default(deviceSearchDefaults.range).catch(deviceSearchDefaults.range),
});
