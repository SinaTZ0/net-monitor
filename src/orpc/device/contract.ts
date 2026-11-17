import { asyncIteratorObject, oc } from "@orpc/contract";
import { z } from "zod";

import {
  DEVICE_ICONS,
  DEVICE_KINDS,
  DEVICE_SIDES,
  DEVICE_STATES,
  EVENT_TYPES,
  SETUP_STAGES,
} from "#/lib/network-constants";
import { commonErrors, errorDataSchema } from "#/orpc/errors";
import { authErrors, roleErrors } from "#/orpc/middleware/auth/auth.errors";
import { SETUP_SECTIONS } from "#/orpc/setup/plan";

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
  buildingId: z.int().nullable(),
  buildingName: z.string().nullable(),
  areaName: z.string().nullable(),
  side: z.enum(DEVICE_SIDES).nullable(),
  notes: z.string(),
  snmpEnabled: z.boolean(),
  icon: z.enum(DEVICE_ICONS).nullable(),
  setupStage: z.enum(SETUP_STAGES).nullable(),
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

/*===== Devices Page =====*/
// Every device on one list (`/devices`): what and where it is, its state, and for a switch the template's sections the
// monitor's sign-in found it lacking (PLAN.md 3.10), so the list says which ones still need setting up.

const deviceRowSchema = z.object({
  id: z.int(),
  name: z.string(),
  kind: z.enum(DEVICE_KINDS),
  mgmtIp: z.string(),
  model: z.string().nullable(),
  buildingId: z.int().nullable(),
  buildingName: z.string().nullable(),
  areaName: z.string().nullable(),
  state: z.enum(DEVICE_STATES),
  since: z.date().nullable(),
  /** Empty when the switch has the whole template, or isn't a switch. */
  missing: z.array(z.enum(SETUP_SECTIONS)),
  /** Where the add flow stopped for a switch not finished yet; null once finished. */
  setupStage: z.enum(SETUP_STAGES).nullable(),
  /** An other device's icon; null for the default. */
  icon: z.enum(DEVICE_ICONS).nullable(),
  /** The monitor signs in to it: its running-config is archived. */
  sshEnabled: z.boolean(),
});

export type DeviceRow = z.infer<typeof deviceRowSchema>;

/*===== Adding a Switch =====*/
// `/devices/add` (PLAN.md 3.10), in stages. The monitor signs in at the address with its own account, names the switch
// by its hostname, backs its config up and reads its CDP, and stores it unfinished (`setupStage` `kind`). An admin then
// confirms what it is (`confirmKind`), sets it up (the `setup` procedures), and waits for its first ping and SNMP
// answers (`setStage`). An unfinished switch is continued from the stage it stopped at.

/** Where it was added from: a building's map puts it in that building. Null: no building yet. */
const addedInSchema = z.int().positive().nullable();

const deviceAddSwitchInputSchema = z.strictObject({ mgmtIp: z.string().max(100), buildingId: addedInSchema });

export type DeviceAddSwitchInput = z.infer<typeof deviceAddSwitchInputSchema>;

const deviceAddSwitchOutputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("added"), deviceId: z.int(), name: z.string() }),
  /** A switch added before at this address and not finished: the flow continues it. */
  z.object({ kind: z.literal("unfinished"), deviceId: z.int(), name: z.string() }),
  /**
   * Nothing was stored. `off`: the monitor's account isn't set. `silent`: nothing answered SSH. `failed`: something
   * answered, but the monitor couldn't sign in or read it; `reason` is the SSH side's English, never a password.
   */
  z.object({ kind: z.literal("not-ready"), cause: z.enum(["off", "silent", "failed"]), reason: z.string() }),
]);

export type DeviceAddSwitchOutput = z.infer<typeof deviceAddSwitchOutputSchema>;

/** A switch's kind an admin confirms: it was guessed from its model. */
export const SWITCH_KINDS = ["switch", "core"] as const;

/*===== Adding Another Device =====*/
// An access point or another device: a name, an address and (not for an access point) an icon. Only pinged.

const deviceAddOtherInputSchema = z.strictObject({
  kind: z.enum(["ap", "other"]),
  name: z.string().max(200),
  mgmtIp: z.string().max(100),
  /** Ignored for an access point. */
  icon: z.enum(DEVICE_ICONS).nullable(),
  buildingId: addedInSchema,
});

export type DeviceAddOtherInput = z.infer<typeof deviceAddOtherInputSchema>;

/*===== Adding by the Old Form =====*/
// What the range's add stores each switch with: a building, a floor and a parent given by hand.

const deviceCreateInputSchema = z.strictObject({
  /** Empty for a switch or core: it takes the hostname its own `show version` gives. */
  name: z.string().max(200),
  mgmtIp: z.string().max(100),
  kind: z.enum(DEVICE_KINDS),
  buildingId: z.int().positive(),
  /** Its floor; null leaves it off the map until it is dragged onto one. */
  areaId: z.int().positive().nullable(),
  /** The next device toward the core. */
  parentDeviceId: z.int().positive().nullable(),
  /** Empty for unknown. A switch or core's own `show version` replaces it once the monitor signs in. */
  model: z.string().max(200),
});

export type DeviceCreateInput = z.infer<typeof deviceCreateInputSchema>;

const deviceCreateOutputSchema = z.discriminatedUnion("kind", [
  /**
   * `name`: as stored, the switch's hostname when none was given. `missing`: the template's sections the switch lacks,
   * which the setup page lists (empty when complete).
   */
  z.object({ kind: z.literal("added"), id: z.int(), name: z.string(), missing: z.array(z.enum(SETUP_SECTIONS)) }),
  /**
   * Nothing was stored: the monitor couldn't sign in to the switch. `off` when its account isn't set, else `reason`
   * is the SSH side's (English, never a password).
   */
  z.object({ kind: z.literal("not-ready"), cause: z.enum(["off", "failed"]), reason: z.string() }),
]);

export type DeviceCreateOutput = z.infer<typeof deviceCreateOutputSchema>;

/*===== Adding a Range =====*/
// An admin gives a range of addresses (at most a /24) and where the switches in it are; every address the monitor's
// own SSH sign-in works on is added as a monitored switch named by its own hostname. An address where nothing answers,
// or the sign-in fails, stores nothing (PLAN.md 3.10).

const deviceAddRangeInputSchema = z.strictObject({
  from: z.string().max(100),
  to: z.string().max(100),
  buildingId: z.int().positive(),
  areaId: z.int().positive().nullable(),
  parentDeviceId: z.int().positive().nullable(),
});

export type DeviceAddRangeInput = z.infer<typeof deviceAddRangeInputSchema>;

export const RANGE_OUTCOMES = [
  /** Stored and monitored. */
  "added",
  /** A device already has the address; left as it is. */
  "exists",
  /** Nothing answered SSH. */
  "silent",
  /** Something answered, but the monitor couldn't sign in, read it or add it: `reason` says why. */
  "failed",
] as const;
export type RangeOutcome = (typeof RANGE_OUTCOMES)[number];

/** One address's outcome, sent as soon as it is known: addresses finish out of order. */
const rangeAddressSchema = z.object({
  address: z.string(),
  outcome: z.enum(RANGE_OUTCOMES),
  /** The device's name: the switch's hostname when added, the stored name when it exists. */
  name: z.string().nullable(),
  deviceId: z.int().nullable(),
  /** `added`: the template's sections the switch lacks, as on the setup page. */
  missing: z.array(z.enum(SETUP_SECTIONS)),
  /** `failed`: English from the SSH side (never a password), or a field rule's message. */
  reason: z.string(),
});

export type RangeAddress = z.infer<typeof rangeAddressSchema>;

/*===== Group Actions =====*/
// An admin selects devices on the devices page and acts on them together (PLAN.md 3.7). The IDs are the selection.

/** At most every device of a large campus; a longer list is a mistake, not a selection. */
export const GROUP_MAX = 500;

export const deviceIdsSchema = z.array(z.int().positive()).min(1).max(GROUP_MAX);

const deviceMoveInputSchema = z.strictObject({
  deviceIds: deviceIdsSchema,
  buildingId: z.int().positive(),
  /** The floor; null takes them off the map until they are dragged onto one. */
  areaId: z.int().positive().nullable(),
});

export type DeviceMoveInput = z.infer<typeof deviceMoveInputSchema>;

/** What the form offers: each building with its floors, and the devices that can be a parent. */
const deviceFormOptionsSchema = z.object({
  buildings: z.array(
    z.object({ id: z.int(), name: z.string(), areas: z.array(z.object({ id: z.int(), name: z.string() })) }),
  ),
  devices: z.array(
    z.object({ id: z.int(), name: z.string(), kind: z.enum(DEVICE_KINDS), buildingId: z.int().nullable() }),
  ),
});

export type DeviceFormOptions = z.infer<typeof deviceFormOptionsSchema>;

/*===== Editing a Device =====*/
// An admin corrects what a device is and its address (PLAN.md 3.7). Its building and floor are not edited here: the
// floor changes by dragging on the map, the building in the map's Arrange panel. Its upstream device isn't either: the
// network tree sets it from CDP (`buildNetworkTree`). A switch or core keeps the name and model its own `show version`
// gave.

const deviceEditOptionsSchema = z.object({
  device: z.object({
    id: z.int(),
    name: z.string(),
    kind: z.enum(DEVICE_KINDS),
    mgmtIp: z.string(),
    model: z.string().nullable(),
    buildingName: z.string().nullable(),
    areaName: z.string().nullable(),
    /** The upstream device the network tree gave it, shown, not edited. */
    parentName: z.string().nullable(),
    icon: z.enum(DEVICE_ICONS).nullable(),
  }),
});

export type DeviceEditOptions = z.infer<typeof deviceEditOptionsSchema>;

const deviceUpdateInputSchema = z.strictObject({
  deviceId: z.int().positive(),
  kind: z.enum(DEVICE_KINDS),
  mgmtIp: z.string().max(100),
  /** Kept as stored for a switch or core: its own hostname. */
  name: z.string().max(200),
  /** Kept as stored for a switch or core: its own `show version`. Empty for unknown. */
  model: z.string().max(200),
  /** An other device's icon; ignored for the other kinds. */
  icon: z.enum(DEVICE_ICONS).nullable(),
});

export type DeviceUpdateInput = z.infer<typeof deviceUpdateInputSchema>;

/**
 * The fields a `device_edited` event records, each with its value before and after (a parent by name). The upstream
 * device isn't edited by hand; the network tree records its changes under `parentDeviceId`.
 */
export const DEVICE_EDIT_FIELDS = ["kind", "mgmtIp", "parentDeviceId", "name", "model", "icon"] as const;
export type DeviceEditField = (typeof DEVICE_EDIT_FIELDS)[number];

/*===== Errors =====*/
const notFoundErrors = {
  NOT_FOUND: { message: "Device not found.", data: errorDataSchema },
};

const adminErrors = { ...commonErrors, ...authErrors, ...roleErrors };

const rangeErrors = {
  /** The monitor's own SSH account (`SWITCH_SSH_USER`, `SWITCH_SSH_PASSWORD`) isn't set: nothing can be checked. */
  NOT_CONFIGURED: { message: "The monitor's SSH account isn't set.", data: errorDataSchema },
};

/*===== Procedures =====*/
export const deviceDetailContract = oc
  .errors({ ...commonErrors, ...authErrors, ...notFoundErrors })
  .input(z.strictObject({ deviceId: z.int().positive() }))
  .output(deviceDetailSchema);

/** Every device with its place and state, by building and name: the devices page. */
export const deviceAllContract = oc.errors({ ...commonErrors, ...authErrors }).output(z.array(deviceRowSchema));

/** Every device's ID and name, by name: what a device filter offers (`/events`). */
export const deviceListContract = oc
  .errors({ ...commonErrors, ...authErrors })
  .output(z.array(z.object({ id: z.int(), name: z.string(), kind: z.enum(DEVICE_KINDS) })));

// Admins only: a new device is on everyone's map, and the collector starts polling it.
export const deviceFormOptionsContract = oc.errors(adminErrors).output(deviceFormOptionsSchema);

/**
 * The add flow's first stage. `INVALID_INPUT` carries the field messages: an address that isn't one, or another
 * device's; a building that doesn't exist. A switch the monitor can't sign in to is an answer (`not-ready`), not an
 * error: nothing is stored and the page says why.
 */
export const deviceAddSwitchContract = oc
  .errors(adminErrors)
  .input(deviceAddSwitchInputSchema)
  .output(deviceAddSwitchOutputSchema);

/** Confirms an unfinished switch's kind and moves it on to the set-up stage; then the network tree runs. */
export const deviceConfirmKindContract = oc
  .errors({ ...adminErrors, ...notFoundErrors })
  .input(z.strictObject({ deviceId: z.int().positive(), kind: z.enum(SWITCH_KINDS) }))
  .output(z.object({}));

/** Moves an unfinished switch on to the check stage, or `done` marks it finished. */
export const deviceSetStageContract = oc
  .errors({ ...adminErrors, ...notFoundErrors })
  .input(z.strictObject({ deviceId: z.int().positive(), stage: z.enum(["check", "done"]) }))
  .output(z.object({}));

/**
 * Stores an access point or other device; the collector pings it from its next round. `INVALID_INPUT` carries the
 * field messages: a missing or long name, an address that isn't one or is taken, a building that doesn't exist.
 */
export const deviceAddOtherContract = oc
  .errors(adminErrors)
  .input(deviceAddOtherInputSchema)
  .output(z.object({ deviceId: z.int(), name: z.string() }));

/**
 * Streams each address's outcome as it is known; closing the stream stops the scan after the addresses in flight.
 * `INVALID_INPUT` (before any address) carries the field messages: the range, the building, floor or parent.
 */
export const deviceAddRangeContract = oc
  .errors({ ...adminErrors, ...rangeErrors })
  .input(deviceAddRangeInputSchema)
  .output(asyncIteratorObject(rangeAddressSchema));

/**
 * Removes the devices with everything kept about them: ports, links, traffic, config versions. Their events stay, without
 * the device. IDs that no longer exist are skipped.
 */
export const deviceRemoveContract = oc
  .errors(adminErrors)
  .input(z.strictObject({ deviceIds: deviceIdsSchema }))
  .output(z.object({ removed: z.int() }));

/**
 * Puts the devices in one building and floor; their upstream devices stay (the network tree sets them). A device whose
 * floor changes leaves its place on the map and is laid out again. `INVALID_INPUT` carries the field messages: a
 * building or floor that doesn't exist or doesn't fit.
 */
export const deviceMoveContract = oc
  .errors(adminErrors)
  .input(deviceMoveInputSchema)
  .output(z.object({ moved: z.int() }));

/** What the edit sheet shows for the device: its fields now, where it is, and the upstream device the tree gave it. */
export const deviceEditOptionsContract = oc
  .errors({ ...adminErrors, ...notFoundErrors })
  .input(z.strictObject({ deviceId: z.int().positive() }))
  .output(deviceEditOptionsSchema);

/**
 * Changes what a device is and its address, records the change as a `device_edited` event, then runs the network tree.
 * `INVALID_INPUT` carries the field messages: an address that isn't one or is taken, a name an access point needs.
 * `changed` is empty when nothing was.
 */
export const deviceUpdateContract = oc
  .errors({ ...adminErrors, ...notFoundErrors })
  .input(deviceUpdateInputSchema)
  .output(z.object({ changed: z.array(z.enum(DEVICE_EDIT_FIELDS)) }));

export const deviceContract = {
  detail: deviceDetailContract,
  all: deviceAllContract,
  list: deviceListContract,
  formOptions: deviceFormOptionsContract,
  addSwitch: deviceAddSwitchContract,
  confirmKind: deviceConfirmKindContract,
  setStage: deviceSetStageContract,
  addOther: deviceAddOtherContract,
  addRange: deviceAddRangeContract,
  remove: deviceRemoveContract,
  move: deviceMoveContract,
  editOptions: deviceEditOptionsContract,
  update: deviceUpdateContract,
};
