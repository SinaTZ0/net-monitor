import { oc } from "@orpc/contract";
import { z } from "zod";

import { DEVICE_STATES } from "#/lib/network-constants";
import { persianText } from "#/lib/persian-text";
import { commonErrors, errorDataSchema } from "#/orpc/errors";
import { authErrors, roleErrors } from "#/orpc/middleware/auth/auth.errors";
import { m } from "#/paraglide/messages";

/*===== Jack Finder =====*/
// `/tools/jack-finder` (PLAN.md 3.12): which switch port a wall jack is patched to. The person hunting plugs a laptop
// into the jack and out again a few times; the switches' `%LINK-3-UPDOWN` lines reach the monitor over syslog as
// `port_up` / `port_down` events, and the page ranks the ports that changed since the hunt started.

/** A hunt reads the events of its last two hours at most: an older start has ended. */
export const JACK_HUNT_MAX_MS = 2 * 60 * 60_000;
/** A watch returns at most this many port events, newest first; a hunt makes a few dozen. */
export const JACK_WATCH_LIMIT = 1000;

/** The switches a hunt watches: a floor of a building, or the whole building when `areaId` is absent. */
export const jackScopeInputSchema = z.strictObject({
  buildingId: z.int().positive(),
  areaId: z.int().positive().optional(),
});

export type JackScopeInput = z.infer<typeof jackScopeInputSchema>;

/*------ Places ------*/

const jackPlacesSchema = z.object({
  /** In the order the campus view lists them. */
  buildings: z.array(
    z.object({
      id: z.int(),
      name: z.string(),
      /** Switches and cores in the building, a floor or not. */
      switches: z.int(),
      areas: z.array(z.object({ id: z.int(), name: z.string(), switches: z.int() })),
    }),
  ),
});

export type JackPlaces = z.infer<typeof jackPlacesSchema>;

/*------ Scope ------*/

/** Why a switch's port changes may not reach the monitor; the page names such a switch beside the result. */
export const JACK_SWITCH_PROBLEMS = ["no_logging", "not_set_up", "down", "silent_ports"] as const;
export type JackSwitchProblem = (typeof JACK_SWITCH_PROBLEMS)[number];

const jackSwitchSchema = z.object({
  id: z.int(),
  name: z.string(),
  areaName: z.string().nullable(),
  state: z.enum(DEVICE_STATES),
  /** When the monitor last received any syslog line from it; null if never. */
  lastSyslogAt: z.date().nullable(),
  problems: z.array(z.enum(JACK_SWITCH_PROBLEMS)),
  /** Ports with `no logging event link-status` in the archived running-config: they never log a change. */
  silentPorts: z.array(z.string()),
  /** Trunk ports (`switchport mode trunk`), from the archived running-config: never a wall jack's port. */
  trunkPorts: z.array(z.string()),
  /** Each access port's VLAN (`switchport access vlan`), by short port name, from the archived running-config. */
  vlans: z.record(z.string(), z.int()),
  /** Each port's description, by short port name (`ifAlias`, read over SNMP). Empty ones are left out. */
  descriptions: z.record(z.string(), z.string()),
  /** The wall jack named on each port (`Room 312 · B`), by short port name. */
  jacks: z.record(z.string(), z.string()),
});

export type JackSwitch = z.infer<typeof jackSwitchSchema>;

const jackScopeSchema = z.object({
  building: z.object({ id: z.int(), name: z.string() }),
  /** Null for the whole building. */
  area: z.object({ id: z.int(), name: z.string() }).nullable(),
  switches: z.array(jackSwitchSchema),
});

export type JackScope = z.infer<typeof jackScopeSchema>;

/*------ Watch ------*/

const jackPortEventSchema = z.object({
  id: z.int(),
  /** When the monitor received the line (the switches' clocks can't be trusted, PLAN.md 3.2). */
  at: z.date(),
  deviceId: z.int(),
  /** Short port name (`Gi0/7`). */
  port: z.string(),
  state: z.enum(["up", "down"]),
});

export type JackPortEvent = z.infer<typeof jackPortEventSchema>;

/*------ Contracts ------*/

/** The buildings and floors a hunt can watch, with how many switches each holds. */
export const jackPlacesContract = oc.errors({ ...commonErrors, ...authErrors }).output(jackPlacesSchema);

/** The server's clock, which a hunt starts from: a phone's clock can be minutes off. */
export const jackClockContract = oc.errors({ ...commonErrors, ...authErrors }).output(z.object({ now: z.date() }));

/** The switches of a floor or building, with what the page needs to trust and explain a result. */
export const jackScopeContract = oc
  .errors({
    ...commonErrors,
    ...authErrors,
    NOT_FOUND: { message: "The building or floor does not exist.", data: errorDataSchema },
  })
  .input(jackScopeInputSchema)
  .output(jackScopeSchema);

/**
 * The port changes of the scope's switches since the hunt started, newest first. Ports on the map's links (uplinks)
 * and `administratively down` lines are left out: neither is a wall jack being plugged.
 */
export const jackWatchContract = oc
  .errors({ ...commonErrors, ...authErrors })
  .input(jackScopeInputSchema.extend({ since: z.date() }))
  .output(
    z.object({
      now: z.date(),
      /** The start is older than `JACK_HUNT_MAX_MS`: no events are read. */
      ended: z.boolean(),
      events: z.array(jackPortEventSchema),
    }),
  );

/*------ Name ------*/

export const JACK_LABEL_MAX_LENGTH = 60;

/** A wall jack's name as people write it on the plate: a room and a letter, often Persian. Empty removes the name. */
export const jackLabelSchema = persianText().max(JACK_LABEL_MAX_LENGTH, {
  error: () => m.jack_name_too_long({ max: JACK_LABEL_MAX_LENGTH }),
});

/** A switch port's short name as syslog writes it: `Gi0/7`, `Fa0/24`, `Gi1/0/48`, `Te1/1/1`. */
const jackPortSchema = z
  .string()
  .max(32)
  .regex(/^[A-Za-z]+\d+(\/\d+)*$/);

/**
 * Names (or renames) the wall jack on a switch port, or removes the name with an empty label. Admins only: names are
 * shared with everyone, as the map is. The switch's own port description is left as it is.
 */
export const jackNameContract = oc
  .errors({
    ...commonErrors,
    ...authErrors,
    ...roleErrors,
    NOT_FOUND: { message: "The switch does not exist.", data: errorDataSchema },
  })
  .input(z.strictObject({ deviceId: z.int().positive(), port: jackPortSchema, label: jackLabelSchema }))
  .output(z.object({ deviceId: z.int(), port: z.string(), label: z.string().nullable() }));

export const jackContract = {
  places: jackPlacesContract,
  clock: jackClockContract,
  scope: jackScopeContract,
  watch: jackWatchContract,
  name: jackNameContract,
};
