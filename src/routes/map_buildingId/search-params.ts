import { z } from "zod";

import { TRAFFIC_RANGES } from "#/lib/traffic";

/*===== Building Map Search =====*/
// The map's filters and the open device or link chart, so a link to the page shows the same view (docs/frontend/search-params.md).

export const MAP_VIEWS = ["map", "compact"] as const;

export const mapSearchDefaults = { view: "map", aps: true, problems: false, range: "1h" } as const;

export const mapSearchSchema = z.object({
  /** The diagram, or the compact status wall (also the wall screen's view). */
  view: z.enum(MAP_VIEWS).default(mapSearchDefaults.view).catch(mapSearchDefaults.view),
  /** Draw the access points. */
  aps: z.boolean().default(mapSearchDefaults.aps).catch(mapSearchDefaults.aps),
  /** Fade what is up, so problems stand out. */
  problems: z.boolean().default(mapSearchDefaults.problems).catch(mapSearchDefaults.problems),
  /** The device whose sheet is open. */
  device: z.int().positive().optional().catch(undefined),
  /** The link whose traffic chart is open. */
  link: z.int().positive().optional().catch(undefined),
  /** That chart's time range. */
  range: z.enum(TRAFFIC_RANGES).default(mapSearchDefaults.range).catch(mapSearchDefaults.range),
});
