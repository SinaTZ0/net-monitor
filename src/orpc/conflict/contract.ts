import { oc } from "@orpc/contract";
import { z } from "zod";

import { persianText } from "#/lib/persian-text";
import { commonErrors } from "#/orpc/errors";
import { hostPlaceSchema } from "#/orpc/host/contract";
import { authErrors, roleErrors } from "#/orpc/middleware/auth/auth.errors";
import { m } from "#/paraglide/messages";

/*===== IP Conflicts =====*/
// `/tools/ip-conflicts` (PLAN.md 3.12, item 4): two machines with one IP. From the cores' ARP reads (every 5 minutes,
// `arp_change`): an IP whose MAC flip-flops between machines (`findConflicts`), each machine with the access port it is
// plugged into (`mac_seen`). From syslog (`ip_duplicate` events): a switch whose own address another machine took, with
// where that machine is plugged in.

/** The windows the page offers, in days. */
export const CONFLICT_WINDOW_DAYS = [1, 7] as const;
export type ConflictWindowDays = (typeof CONFLICT_WINDOW_DAYS)[number];

const machineSchema = z.object({
  /** Cisco's dotted form, lower case. */
  mac: z.string(),
  /** A hypervisor's made-up MAC: a virtual machine. */
  virtual: z.boolean(),
  /** How often it took the IP in the flips. */
  takes: z.int(),
  /** When the core's ARP table last gave it the IP. */
  lastHadAt: z.date().nullable(),
  /** The access port it was last seen on; null when on none (Wi-Fi through a controller, behind a switch not read). */
  place: hostPlaceSchema.nullable(),
});

export type ConflictMachine = z.infer<typeof machineSchema>;

const noteSchema = z.object({ text: z.string(), at: z.date() }).nullable();

const conflictSchema = z.object({
  /** The core whose ARP table flipped. */
  coreId: z.int(),
  coreName: z.string(),
  /** That core's last ARP read that worked: a machine that had the IP then has it now. */
  coreReadAt: z.date().nullable(),
  ip: z.string(),
  /** The core's interface the IP is on (`Vlan20`). */
  interface: z.string().nullable(),
  vlan: z.int().nullable(),
  /** Its last flip is within `CONFLICT_ACTIVE_MINUTES`. */
  active: z.boolean(),
  /** MAC changes in the flipping episodes. */
  changes: z.int(),
  firstAt: z.date(),
  lastAt: z.date(),
  /** The most flips first. */
  machines: z.array(machineSchema),
  /** An admin marked the IP as a known conflict, saying why. */
  note: noteSchema,
});

export type IpConflict = z.infer<typeof conflictSchema>;

const takenSchema = z.object({
  /** The switch that logged `%IP-4-DUPADDR`; null when it isn't a known device. */
  deviceId: z.int().nullable(),
  /** Its name, or the address that sent the line. */
  deviceName: z.string(),
  /** `Building · Floor`, or null for a switch not placed. */
  place: z.string().nullable(),
  ip: z.string(),
  interface: z.string(),
  /** The other machine. */
  mac: z.string(),
  virtual: z.boolean(),
  /** Where the other machine is plugged in; null when on no access port the monitor reads. */
  macPlace: hostPlaceSchema.nullable(),
  /** Lines the switch logged. */
  count: z.int(),
  firstAt: z.date(),
  lastAt: z.date(),
  /** The last line is within `CONFLICT_ACTIVE_MINUTES`. */
  active: z.boolean(),
});

export type TakenAddress = z.infer<typeof takenSchema>;

const conflictListSchema = z.object({
  /** The server's clock, for "how long ago" on a phone whose clock may be off. */
  now: z.date(),
  days: z.int(),
  /** Whether the monitor has a switch account (`SWITCH_SSH_USER`); without one no ARP table is read. */
  accountSet: z.boolean(),
  /** The cores' ARP reads, which the first half needs. */
  arp: z.object({
    /** Cores the monitor reads (kind core, SSH on). */
    cores: z.int(),
    /** The latest read that worked, of any core; null when none has. */
    readAt: z.date().nullable(),
    /** A core whose last attempt failed, and why. */
    failed: z.object({ name: z.string(), error: z.string() }).nullable(),
    reading: z.boolean(),
  }),
  /** Going on now first, then the latest flip first. */
  conflicts: z.array(conflictSchema),
  /** Going on now first, then the latest line first. */
  taken: z.array(takenSchema),
});

export type ConflictList = z.infer<typeof conflictListSchema>;

/*------ Contracts ------*/

/** The conflicts of the last `days` days. */
export const conflictListContract = oc
  .errors({ ...commonErrors, ...authErrors })
  .input(z.strictObject({ days: z.union([z.literal(1), z.literal(7)]) }))
  .output(conflictListSchema);

export const CONFLICT_NOTE_MAX_LENGTH = 120;

/** Why an IP's conflict is known (`lab test machines`). Empty removes the mark. */
export const conflictNoteSchema = persianText().max(CONFLICT_NOTE_MAX_LENGTH, {
  error: () => m.ipc_note_too_long({ max: CONFLICT_NOTE_MAX_LENGTH }),
});

/**
 * Marks an IP's conflict as known (or not, with an empty note): it is folded on the page and raises no alert. Admins
 * only: the mark is shared with everyone.
 */
export const conflictNoteContract = oc
  .errors({ ...commonErrors, ...authErrors, ...roleErrors })
  .input(z.strictObject({ ip: z.ipv4(), note: conflictNoteSchema }))
  .output(z.object({ note: z.string().nullable() }));

export const conflictContract = {
  list: conflictListContract,
  note: conflictNoteContract,
};
