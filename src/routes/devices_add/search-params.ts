import { z } from "zod";

import { DEVICE_ICONS } from "#/lib/network-constants";
import { GROUP_MAX } from "#/orpc/device/contract";

/*===== Add Search =====*/
// Where the add page is, in the address (docs/frontend/search-params.md): what is being added, the unfinished switch
// (or switches) being continued, and what the page was opened with (an address from the topology check, a building's
// map).

export const ADD_TYPES = ["switch", "other"] as const;
export type AddType = (typeof ADD_TYPES)[number];

export const devicesAddSearchSchema = z.object({
  type: z.enum(ADD_TYPES).optional().catch(undefined),
  /** A switch's address stage shows the range form rather than one address. */
  range: z.boolean().optional().catch(undefined),
  /** An unfinished switch: the flow continues it from where it stopped. */
  device: z.int().positive().optional().catch(undefined),
  /** A range's switches, continued together from the earliest stage among them. */
  batch: z.array(z.int().positive()).max(GROUP_MAX).optional().catch(undefined),
  /** `all`: every unfinished switch, continued together (the devices page's "Continue all"). */
  continue: z.enum(["all"]).optional().catch(undefined),
  /** The address to start from (an unknown switch the topology check found). */
  address: z.string().trim().max(100).optional().catch(undefined),
  /** The name to start from (an access point the topology check found). */
  name: z.string().trim().max(200).optional().catch(undefined),
  /** The other device's icon to start from (`wifi` for an access point the topology check found). */
  icon: z.enum(DEVICE_ICONS).optional().catch(undefined),
  /** The building it goes in: the map it was added from. */
  building: z.int().positive().optional().catch(undefined),
});

export type DevicesAddSearch = z.infer<typeof devicesAddSearchSchema>;
