import { z } from "zod";

import { DEVICE_STATES } from "#/lib/network-constants";

/*===== Devices Search =====*/
// The devices page's filters, in the address so a filtered list can be shared and reloaded
// (docs/frontend/search-params.md). The list is small (a campus's devices), so it is read whole and filtered here.

export const devicesSearchDefaults = { q: "" } as const;

export const devicesSearchSchema = z.object({
  /** Matched against the name, address, model and building. */
  q: z.string().trim().max(100).default(devicesSearchDefaults.q).catch(devicesSearchDefaults.q),
  state: z.enum(DEVICE_STATES).optional().catch(undefined),
  /** Only the switches the monitor's sign-in found lacking parts of the template (admins). */
  setup: z.boolean().optional().catch(undefined),
});

export type DevicesSearch = z.infer<typeof devicesSearchSchema>;
