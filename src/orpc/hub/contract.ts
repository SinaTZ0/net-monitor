import { oc } from "@orpc/contract";
import { z } from "zod";

import { persianText } from "#/lib/persian-text";
import { commonErrors, errorDataSchema } from "#/orpc/errors";
import { HUB_KINDS } from "#/orpc/hub/mac-table";
import { authErrors, roleErrors } from "#/orpc/middleware/auth/auth.errors";
import { m } from "#/paraglide/messages";

/*===== Hub Finder =====*/
// `/tools/hub-finder` (PLAN.md 3.12, item 2): access ports with more than one MAC address, most often an unmanaged
// switch or hub under a desk. Every 30 minutes the monitor reads each switch's `show mac address-table dynamic` over
// SSH with its own account and keeps, per port, what it holds now and the most it held. Uplinks, trunks and switch
// neighbours are left out, and so are the ports of access points and of hubs an admin added (`portRoles`); the other
// usual false alarms (an IP phone with a PC behind it, a PC with virtual machines) are labelled rather than hidden.

/** How often every switch's MAC table is read. A MAC ages out of it after 5 minutes idle. */
export const HUB_READ_EVERY_MINUTES = 30;
/** A port is listed while it held more than one MAC within this many days. */
export const HUB_WINDOW_DAYS = 7;

const macSchema = z.object({
  vlan: z.int(),
  /** Cisco's dotted form, lower case (`0050.56a1.0001`). */
  mac: z.string(),
  /** A hypervisor's made-up MAC (VMware, VirtualBox, Hyper-V…): a virtual machine on the PC. */
  virtual: z.boolean(),
});

const hubSwitchSchema = z.object({
  id: z.int(),
  name: z.string(),
  buildingId: z.int().nullable(),
  buildingName: z.string().nullable(),
  areaName: z.string().nullable(),
  /** The last read that worked; null if none did yet. */
  readAt: z.date().nullable(),
  /** Why the last attempt failed; null when it worked or none was made. */
  error: z.string().nullable(),
  /** A read someone asked for hasn't finished yet. */
  reading: z.boolean(),
});

export type HubSwitch = z.infer<typeof hubSwitchSchema>;

const hubPortSchema = z.object({
  deviceId: z.int(),
  /** Short port name (`Gi0/7`). */
  port: z.string(),
  /** What the port most likely has behind it, judged from its busiest read (`judgePort`). */
  kind: z.enum(HUB_KINDS),
  /** What it held at the switch's last read. */
  macs: z.array(macSchema),
  readAt: z.date(),
  /** Its busiest read within the window. */
  peakMacs: z.array(macSchema),
  peakAt: z.date(),
  firstSeenAt: z.date(),
  /** The last read that found more than one MAC. */
  lastSeenAt: z.date(),
  accessVlan: z.int().nullable(),
  voiceVlan: z.int().nullable(),
  /** The port's description (`ifAlias`); null when it has none. */
  description: z.string().nullable(),
  /** The wall jack named on the jack finder (`Room 312 · B`). */
  jack: z.string().nullable(),
  /** An admin marked the port as expected, saying why. */
  note: z.object({ text: z.string(), at: z.date() }).nullable(),
});

export type HubPort = z.infer<typeof hubPortSchema>;

const hubListSchema = z.object({
  /** The server's clock, for "how long ago" on a phone whose clock may be off. */
  now: z.date(),
  /** Whether the monitor has a switch account (`SWITCH_SSH_USER`); without one nothing is read. */
  accountSet: z.boolean(),
  /** Every switch and core whose SSH the monitor uses, by building, floor and name. */
  switches: z.array(hubSwitchSchema),
  /** Ports that held more than one MAC within `HUB_WINDOW_DAYS`, most MACs first. */
  ports: z.array(hubPortSchema),
});

export type HubList = z.infer<typeof hubListSchema>;

/*------ Contracts ------*/

export const hubListContract = oc.errors({ ...commonErrors, ...authErrors }).output(hubListSchema);

/**
 * Reads the MAC tables now, of one building's switches or of all of them, instead of waiting for the next round. The
 * reads run in the background; `queued` says how many switches that is.
 */
export const hubReadContract = oc
  .errors({
    ...commonErrors,
    ...authErrors,
    NOT_CONFIGURED: { message: "The monitor has no switch account.", data: errorDataSchema },
  })
  .input(z.strictObject({ buildingId: z.int().positive().optional() }))
  .output(z.object({ queued: z.int() }));

export const HUB_NOTE_MAX_LENGTH = 120;

/** Why a port with several MACs is expected (`AP in the lab`). Empty removes the mark. */
export const hubNoteSchema = persianText().max(HUB_NOTE_MAX_LENGTH, {
  error: () => m.hub_note_too_long({ max: HUB_NOTE_MAX_LENGTH }),
});

/** Marks a port as expected (or not, with an empty note). Admins only: the mark is shared with everyone. */
export const hubNoteContract = oc
  .errors({
    ...commonErrors,
    ...authErrors,
    ...roleErrors,
    NOT_FOUND: { message: "The switch does not exist.", data: errorDataSchema },
  })
  .input(
    z.strictObject({
      deviceId: z.int().positive(),
      port: z
        .string()
        .max(32)
        .regex(/^[A-Za-z]+\d+(\/\d+)*$/),
      note: hubNoteSchema,
    }),
  )
  .output(z.object({ note: z.string().nullable() }));

export const hubContract = {
  list: hubListContract,
  read: hubReadContract,
  note: hubNoteContract,
};
