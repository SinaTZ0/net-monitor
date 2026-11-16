import { oc } from "@orpc/contract";
import { z } from "zod";

import { DEVICE_KINDS, DEVICE_SIDES, DEVICE_STATES, EVENT_TYPES } from "#/lib/network-constants";
import { commonErrors, errorDataSchema } from "#/orpc/errors";
import { authErrors, roleErrors } from "#/orpc/middleware/auth/auth.errors";

/*===== Device Page =====*/
// One device in full (PLAN.md 3.7 → `/devices/$deviceId`): what it is and where, its state, its ports with their
// traffic now, and what happened to it lately.

const deviceSummarySchema = z.object({
  id: z.int(),
  name: z.string(),
  kind: z.enum(DEVICE_KINDS),
  mgmtIp: z.string(),
  model: z.string().nullable(),
  osVersion: z.string().nullable(),
  buildingId: z.int(),
  buildingName: z.string(),
  areaName: z.string().nullable(),
  side: z.enum(DEVICE_SIDES).nullable(),
  notes: z.string(),
  snmpEnabled: z.boolean(),
  state: z.enum(DEVICE_STATES),
  since: z.date().nullable(),
  rttMs: z.number().nullable(),
  lastPingAt: z.date().nullable(),
  lastSnmpAt: z.date().nullable(),
  /** Seconds since the switch (its SNMP agent) started, as of `lastSnmpAt`. */
  uptimeSeconds: z.number().nullable(),
});

/** The device at a port's far end, from the links table. */
const portPeerSchema = z.object({
  linkId: z.int(),
  deviceId: z.int().nullable(),
  name: z.string(),
  port: z.string().nullable(),
});

const portSchema = z.object({
  /** The interface's id: what `traffic.port` takes. */
  id: z.int(),
  name: z.string(),
  alias: z.string(),
  speedMbps: z.number().nullable(),
  operStatus: z.string().nullable(),
  /** The latest rates (fast poll for the map's ports, slow for the rest); null without a sample in 10 minutes. */
  inBps: z.number().nullable(),
  outBps: z.number().nullable(),
  /** Input and output errors in the last 24 hours. */
  errors24h: z.int(),
  peer: portPeerSchema.nullable(),
});

export type DevicePort = z.infer<typeof portSchema>;

const deviceEventSchema = z.object({
  id: z.int(),
  at: z.date(),
  type: z.enum(EVENT_TYPES),
  actorUser: z.string().nullable(),
  actorIp: z.string().nullable(),
  data: z.record(z.string(), z.unknown()),
});

const deviceDetailSchema = z.object({
  device: deviceSummarySchema,
  ports: z.array(portSchema),
  /** The port toward the core (the uplink), the chart's first choice; null when the device has no such link. */
  uplinkPortId: z.int().nullable(),
  /** The latest 20, newest first. */
  events: z.array(deviceEventSchema),
});

export type DeviceDetail = z.infer<typeof deviceDetailSchema>;

/*===== Adding a Device =====*/
// An admin adds a device the seed and CDP don't know (PLAN.md 3.7, 3.9). Structure only here; `validation.ts` checks
// meaning (an address, a free-text name) and the service checks the building, floor and parent exist and fit.

const deviceCreateInputSchema = z.strictObject({
  name: z.string().max(200),
  mgmtIp: z.string().max(100),
  kind: z.enum(DEVICE_KINDS),
  buildingId: z.int().positive(),
  /** Its floor; null leaves it off the map until it is dragged onto one. */
  areaId: z.int().positive().nullable(),
  /** The next device toward the core. */
  parentDeviceId: z.int().positive().nullable(),
  /** Empty for unknown. */
  model: z.string().max(200),
  /**
   * Waits for the setup page (PLAN.md 3.10) to give it the monitor's lines: not watched until then, and SNMP and SSH stay
   * off whatever the two below say. Off for a device that already has them, which is watched at once.
   */
  pending: z.boolean(),
  snmpEnabled: z.boolean(),
  sshEnabled: z.boolean(),
});

export type DeviceCreateInput = z.infer<typeof deviceCreateInputSchema>;

/** What the form offers: each building with its floors, and the devices that can be a parent. */
const deviceFormOptionsSchema = z.object({
  buildings: z.array(
    z.object({ id: z.int(), name: z.string(), areas: z.array(z.object({ id: z.int(), name: z.string() })) }),
  ),
  devices: z.array(z.object({ id: z.int(), name: z.string(), kind: z.enum(DEVICE_KINDS), buildingId: z.int() })),
});

export type DeviceFormOptions = z.infer<typeof deviceFormOptionsSchema>;

/*===== Errors =====*/
const notFoundErrors = {
  NOT_FOUND: { message: "Device not found.", data: errorDataSchema },
};

const adminErrors = { ...commonErrors, ...authErrors, ...roleErrors };

/*===== Procedures =====*/
export const deviceDetailContract = oc
  .errors({ ...commonErrors, ...authErrors, ...notFoundErrors })
  .input(z.strictObject({ deviceId: z.int().positive() }))
  .output(deviceDetailSchema);

/** Every device's ID and name, by name: what a device filter offers (`/events`). */
export const deviceListContract = oc
  .errors({ ...commonErrors, ...authErrors })
  .output(z.array(z.object({ id: z.int(), name: z.string(), kind: z.enum(DEVICE_KINDS) })));

// Admins only: a new device is on everyone's map, and the collector starts polling it.
export const deviceFormOptionsContract = oc.errors(adminErrors).output(deviceFormOptionsSchema);

/** `INVALID_INPUT` carries the field messages: an address that isn't one or is taken, a floor of another building. */
export const deviceCreateContract = oc
  .errors(adminErrors)
  .input(deviceCreateInputSchema)
  .output(z.object({ id: z.int() }));

export const deviceContract = {
  detail: deviceDetailContract,
  list: deviceListContract,
  formOptions: deviceFormOptionsContract,
  create: deviceCreateContract,
};
