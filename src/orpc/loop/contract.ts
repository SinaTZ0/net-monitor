import { oc } from "@orpc/contract";
import { z } from "zod";

import { commonErrors } from "#/orpc/errors";
import { authErrors } from "#/orpc/middleware/auth/auth.errors";

/*===== Loops and MAC Flaps =====*/
// `/tools/loops` (PLAN.md 3.12, item 5): the MAC flaps the switches logged (`mac_flap` events, folded per switch and
// port pair by the syslog listener), grouped per switch and port pair over a window, loops first. Nothing is read from
// the switches: it is all syslog. A switch's own address taken (`ip_duplicate`) is on `/tools/ip-conflicts`.

/** The windows the page offers, in days. */
export const LOOP_WINDOW_DAYS = [1, 7] as const;
export type LoopWindowDays = (typeof LOOP_WINDOW_DAYS)[number];

/** At most this many flap events are read for one window: a loop that lasts a week makes about 170 per port pair. */
export const LOOP_EVENT_LIMIT = 5000;

const loopPortSchema = z.object({
  /** Short port name (`Gi0/5`, `Po1`). */
  name: z.string(),
  /** The port's description (`ifAlias`); null when it has none. */
  description: z.string().nullable(),
  /** The wall jack named on the jack finder (`Room 312 · B`). */
  jack: z.string().nullable(),
  /** The port is an end of a link on the map: the device (or label) at the other end. */
  linkTo: z.string().nullable(),
  /** `switchport mode trunk` in the archived running-config: an uplink or a link to another switch. */
  trunk: z.boolean(),
});

export type LoopPort = z.infer<typeof loopPortSchema>;

const flapMacSchema = z.object({ mac: z.string(), vlan: z.int(), count: z.int() });

const loopGroupSchema = z.object({
  deviceId: z.int(),
  deviceName: z.string(),
  /** `Building · Floor`, or null for a switch not placed. */
  place: z.string().nullable(),
  ports: z.tuple([loopPortSchema, loopPortSchema]),
  /** One of its episodes had `LOOP_MIN_MACS` or more MACs flapping at once: a loop, not a machine moving. */
  loop: z.boolean(),
  /** The most different MACs of one episode. */
  peakMacs: z.int(),
  /** Every MAC reported in the window, most reported first. */
  macs: z.array(flapMacSchema),
  /** Some episode had more MACs than it lists. */
  truncated: z.boolean(),
  vlans: z.array(z.int()),
  /** Flap lines in all. */
  count: z.int(),
  /** Episodes (events): lines minutes apart are one. */
  episodes: z.int(),
  firstAt: z.date(),
  lastAt: z.date(),
});

export type LoopGroup = z.infer<typeof loopGroupSchema>;

/** Why a switch's flap lines may not reach the monitor. */
export const LOOP_SWITCH_PROBLEMS = ["no_logging", "not_set_up", "down", "never_logged"] as const;
export type LoopSwitchProblem = (typeof LOOP_SWITCH_PROBLEMS)[number];

const loopListSchema = z.object({
  /** The server's clock, for "how long ago" on a phone whose clock may be off. */
  now: z.date(),
  days: z.int(),
  /** Switches and cores the monitor knows. */
  switchCount: z.int(),
  /** Loops first, then by the last flap, newest first. */
  groups: z.array(loopGroupSchema),
  /** Switches whose lines may not reach the monitor, so a quiet page isn't read as "no loop" for them. */
  troubled: z.array(z.object({ id: z.int(), name: z.string(), problems: z.array(z.enum(LOOP_SWITCH_PROBLEMS)) })),
});

export type LoopList = z.infer<typeof loopListSchema>;

/*------ Contracts ------*/

/** The flaps of the last `days` days. */
export const loopListContract = oc
  .errors({ ...commonErrors, ...authErrors })
  .input(z.strictObject({ days: z.union([z.literal(1), z.literal(7)]) }))
  .output(loopListSchema);

export const loopContract = {
  list: loopListContract,
};
