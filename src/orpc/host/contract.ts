import { oc } from "@orpc/contract";
import { z } from "zod";

import { commonErrors, errorDataSchema } from "#/orpc/errors";
import { authErrors } from "#/orpc/middleware/auth/auth.errors";

/*===== Find a Host =====*/
// `/tools/find-host` (PLAN.md 3.12, item 3): a MAC (whole, or a part of one from a sticker) or an IP → the switch and
// access port the machine is plugged into. The hub finder's MAC-table reads (every 30 minutes) record every MAC of
// every access port (`mac_seen`); the cores' ARP tables, read every 5 minutes (`arp_entry`), turn an IP into a MAC.

/** How often the cores' ARP tables are read: one device each, a cheap command. */
export const HOST_ARP_EVERY_MINUTES = 5;
/** How far back a host is looked for: the retention of `mac_seen` and `arp_entry`. */
export const HOST_WINDOW_DAYS = 30;
/** The most MACs a part of one returns. */
export const HOST_PARTIAL_LIMIT = 20;
/** The longest query: an IP or a MAC with separators fits with room to spare. */
export const HOST_QUERY_MAX_LENGTH = 64;

const hostQuerySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("mac"), mac: z.string() }),
  z.object({ kind: z.literal("partial"), digits: z.string() }),
  z.object({ kind: z.literal("ip"), ip: z.string() }),
  z.object({ kind: z.literal("invalid") }),
]);

export const hostPlaceSchema = z.object({
  deviceId: z.int(),
  deviceName: z.string(),
  buildingId: z.int().nullable(),
  buildingName: z.string().nullable(),
  areaName: z.string().nullable(),
  /** Short port name (`Gi0/7`). */
  port: z.string(),
  vlan: z.int(),
  /** The port's description (`ifAlias`); null when it has none. */
  description: z.string().nullable(),
  /** The wall jack named on the jack finder (`Room 312 · B`). */
  jack: z.string().nullable(),
  /** The port is an access point's: the machine is one of its wireless clients. */
  viaAp: z.boolean(),
  firstSeenAt: z.date(),
  lastSeenAt: z.date(),
  /** The switch's last read that worked: later than `lastSeenAt` means the MAC wasn't there any more. */
  readAt: z.date().nullable(),
  /** A read of the switch someone asked for hasn't finished yet. */
  reading: z.boolean(),
});

export type HostPlace = z.infer<typeof hostPlaceSchema>;

const hostMatchSchema = z.object({
  /** Cisco's dotted form, lower case. */
  mac: z.string(),
  /** A hypervisor's made-up MAC: a virtual machine. */
  virtual: z.boolean(),
  /** The core's own address, not a host's (an IP query for the gateway). */
  own: z.boolean(),
  /** For an IP query: when this MAC had the IP, first and last. */
  ipFirstSeenAt: z.date().nullable(),
  ipLastSeenAt: z.date().nullable(),
  /** The IPs the cores' ARP tables gave this MAC, the latest first. */
  ips: z.array(z.object({ ip: z.string(), lastSeenAt: z.date() })),
  /** Where it was seen, the latest first: the first is where it is (or was last), the rest where it was before. */
  places: z.array(hostPlaceSchema),
});

export type HostMatch = z.infer<typeof hostMatchSchema>;

const hostResultSchema = z.object({
  /** The server's clock, for "how long ago" on a phone whose clock may be off. */
  now: z.date(),
  /** Whether the monitor has a switch account (`SWITCH_SSH_USER`); without one nothing is read. */
  accountSet: z.boolean(),
  query: hostQuerySchema,
  matches: z.array(hostMatchSchema),
  /** A part of a MAC matched more than `HOST_PARTIAL_LIMIT`: only the first are listed. */
  truncated: z.boolean(),
  /** The last MAC-table read that worked, of any switch; null when none has yet. */
  macReadAt: z.date().nullable(),
  /** The cores' ARP reads, which an IP query needs. */
  arp: z.object({
    /** Cores the monitor reads (kind core, SSH on). */
    cores: z.int(),
    /** The latest read that worked, of any core; null when none has. */
    readAt: z.date().nullable(),
    /** Why the latest attempt failed, of a core whose last attempt did. */
    error: z.string().nullable(),
    reading: z.boolean(),
  }),
});

export type HostResult = z.infer<typeof hostResultSchema>;

/*------ Contracts ------*/

/** Looks a host up. Never fails on what was typed: an unreadable query comes back as `kind: "invalid"`. */
export const hostFindContract = oc
  .errors({ ...commonErrors, ...authErrors })
  .input(z.strictObject({ q: z.string().max(HOST_QUERY_MAX_LENGTH) }))
  .output(hostResultSchema);

/**
 * Reads now instead of waiting for the next round: one switch's MAC table (`deviceId`, the one a card shows) and/or the
 * cores' ARP tables (`arp`). The reads run in the background; `queued` says how many devices that is.
 */
export const hostReadContract = oc
  .errors({
    ...commonErrors,
    ...authErrors,
    NOT_CONFIGURED: { message: "The monitor has no switch account.", data: errorDataSchema },
  })
  .input(z.strictObject({ deviceId: z.int().positive().optional(), arp: z.boolean().optional() }))
  .output(z.object({ queued: z.int() }));

export const hostContract = {
  find: hostFindContract,
  read: hostReadContract,
};
