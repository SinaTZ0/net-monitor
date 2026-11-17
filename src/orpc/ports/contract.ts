import { oc } from "@orpc/contract";
import { z } from "zod";

import { DEVICE_STATES, LINK_KINDS } from "#/lib/network-constants";
import { commonErrors } from "#/orpc/errors";
import { authErrors } from "#/orpc/middleware/auth/auth.errors";
import { ERROR_CAUSES } from "#/orpc/ports/error-causes";

/*===== Port Tools =====*/
// Two small tools from what the poller already collects (PLAN.md 3.12, item 5), both read-only:
// - `/tools/unused-ports`: access ports not up for a month, to reclaim them or find dead wall jacks.
// - `/tools/error-ports`: ports counting input or output errors, to find bad cables and duplex mismatches.

const placeSchema = z.object({
  id: z.int(),
  name: z.string(),
  buildingId: z.int().nullable(),
  buildingName: z.string().nullable(),
  areaName: z.string().nullable(),
});

/*===== Unused Ports =====*/

const unusedPortSchema = z.object({
  /** Short name (`Gi0/7`). */
  port: z.string(),
  /** The last poll that read it up; null if none did since the monitor watches the switch. */
  lastUpAt: z.date().nullable(),
  /** `ifAlias`, or the running-config's `description`; null when it has none. */
  description: z.string().nullable(),
  /** The wall jack named on the jack finder (`Room 312 · B`). */
  jack: z.string().nullable(),
  accessVlan: z.int().nullable(),
});

export type UnusedPort = z.infer<typeof unusedPortSchema>;

const unusedSwitchSchema = placeSchema.extend({
  state: z.enum(DEVICE_STATES),
  /** When the monitor started watching it (its added time). */
  watchedSince: z.date(),
  /** Whether SNMP ever listed its ports; without that nothing is known. */
  polled: z.boolean(),
  /** Access ports that count (not shut down): the M of "N of M unused". */
  accessPorts: z.int(),
  /** Not up for `UNUSED_AFTER_DAYS`, or never up on a switch watched that long; longest unused first. */
  unused: z.array(unusedPortSchema),
  /** Never seen up on a switch watched for less than `UNUSED_AFTER_DAYS`: not known yet. */
  waiting: z.array(unusedPortSchema),
  /** Shut down by hand in the archived running-config. */
  shutdown: z.array(unusedPortSchema),
});

export type UnusedSwitch = z.infer<typeof unusedSwitchSchema>;

const unusedListSchema = z.object({
  /** The server's clock, for "how long ago". */
  now: z.date(),
  /** Every switch and core, by building, floor and name. */
  switches: z.array(unusedSwitchSchema),
});

export type UnusedList = z.infer<typeof unusedListSchema>;

export const portsUnusedContract = oc.errors({ ...commonErrors, ...authErrors }).output(unusedListSchema);

/*===== Error Ports =====*/

/**
 * How often the poller reads a port's counters (`FAST_POLL_MS` and `SLOW_POLL_MS` in the collector, which the browser
 * can't import): every port is read, links on the map more often.
 */
export const PORT_POLL_SECONDS = { mapLinks: 30, otherPorts: 5 * 60 };

/** The two windows the list looks back over; samples are kept 7 days. */
export const ERROR_WINDOWS = { "24h": 24, "7d": 7 * 24 } as const;
export type ErrorWindow = keyof typeof ERROR_WINDOWS;
export const ERROR_WINDOW_KEYS = Object.keys(ERROR_WINDOWS) as ErrorWindow[];

const errorPortSchema = z.object({
  deviceId: z.int(),
  deviceName: z.string(),
  port: z.string(),
  /** Errors in the window, received and sent. */
  inErrors: z.int(),
  outErrors: z.int(),
  /** Errors in the last hour: still happening. */
  lastHourErrors: z.int(),
  /** Polls in the window that found errors. */
  pollsWithErrors: z.int(),
  /** The first and the last poll in the window that found errors. */
  firstAt: z.date(),
  lastAt: z.date(),
  /** Bytes the port moved in the window, both ways, from its polled rates: errors against traffic. */
  bytes: z.number(),
  description: z.string().nullable(),
  jack: z.string().nullable(),
  /** The port's link on the map, when it is one. */
  link: z.enum(LINK_KINDS).nullable(),
  /** A duplex set by hand in the running-config; null when it negotiates or isn't known. */
  duplex: z.enum(["half", "full"]).nullable(),
  operStatus: z.string().nullable(),
  /** Most likely first (`likelyCauses`). */
  causes: z.array(z.enum(ERROR_CAUSES)),
});

export type ErrorPort = z.infer<typeof errorPortSchema>;

const errorListSchema = z.object({
  now: z.date(),
  window: z.enum(ERROR_WINDOW_KEYS),
  /** Every switch and core, for the building filter and the ports' places. */
  switches: z.array(placeSchema),
  /** Most errors first (`rankErrorPorts`). */
  ports: z.array(errorPortSchema),
});

export type ErrorList = z.infer<typeof errorListSchema>;

export const portsErrorsContract = oc
  .errors({ ...commonErrors, ...authErrors })
  .input(z.strictObject({ window: z.enum(ERROR_WINDOW_KEYS) }))
  .output(errorListSchema);

export const portsContract = {
  unused: portsUnusedContract,
  errors: portsErrorsContract,
};
