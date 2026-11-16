import { asyncIteratorObject, oc } from "@orpc/contract";
import { z } from "zod";

import { DEVICE_KINDS } from "#/lib/network-constants";
import { commonErrors, errorDataSchema } from "#/orpc/errors";
import { authErrors, roleErrors } from "#/orpc/middleware/auth/auth.errors";
import { SETUP_SECTIONS } from "#/orpc/setup/plan";

/*===== Device Setup =====*/
// `/settings/setup` (PLAN.md 3.10): an admin signs in to a waiting switch with their own account, the monitor backs its
// config up, shows the lines of the template (PLAN.md 4.1) it lacks, types them once the admin agrees, checks them,
// and starts monitoring it. Saving to the startup-config is a separate step. The admin's password is sent with each
// step and used for that step only: never stored, queued or logged.

const idSchema = z.int().positive();

/*------ Waiting Devices ------*/
const waitingDeviceSchema = z.object({
  id: z.int(),
  name: z.string(),
  mgmtIp: z.string(),
  kind: z.enum(DEVICE_KINDS),
  buildingId: z.int(),
  buildingName: z.string(),
  areaName: z.string().nullable(),
  createdAt: z.date(),
});

export type WaitingDevice = z.infer<typeof waitingDeviceSchema>;

/** Monitored, but the monitor's own sign-in found these sections of the template missing on the switch. */
const incompleteDeviceSchema = z.object({
  id: z.int(),
  name: z.string(),
  mgmtIp: z.string(),
  kind: z.enum(DEVICE_KINDS),
  buildingName: z.string(),
  areaName: z.string().nullable(),
  missing: z.array(z.enum(SETUP_SECTIONS)),
});

export type IncompleteDevice = z.infer<typeof incompleteDeviceSchema>;

const settingsSchema = z.object({
  /** `MONITOR_ADDRESS`: empty turns the page off. */
  monitor: z.string(),
  ntpServer: z.string(),
  /** Whether the monitor's SNMP user and its switch account can be given (their keys and password are set). */
  snmp: z.boolean(),
  account: z.boolean(),
});

/*------ One Device ------*/
const setupDeviceSchema = z.object({
  id: z.int(),
  name: z.string(),
  mgmtIp: z.string(),
  kind: z.enum(DEVICE_KINDS),
  buildingName: z.string(),
  pending: z.boolean(),
  model: z.string().nullable(),
  osVersion: z.string().nullable(),
  serial: z.string().nullable(),
});

export type SetupDevice = z.infer<typeof setupDeviceSchema>;

/*------ Plan ------*/
const sectionSchema = z.enum(SETUP_SECTIONS);

const planSchema = z.object({
  changes: z.array(z.object({ section: sectionSchema, shown: z.array(z.string()) })),
  present: z.array(z.object({ section: sectionSchema, line: z.string() })),
  notes: z.array(z.object({ level: z.enum(["info", "warning"]), text: z.string() })),
});

export type SetupPlanView = z.infer<typeof planSchema>;

const preparedSchema = z.object({
  facts: z.object({
    hostname: z.string().nullable(),
    model: z.string().nullable(),
    osVersion: z.string().nullable(),
    serial: z.string().nullable(),
  }),
  /** The SSH host key pinned for the switch (`SHA256:…`). */
  hostKey: z.string().nullable(),
  /** The backup taken before anything changes. */
  backup: z.object({ versionId: z.int(), stored: z.boolean() }),
  plan: planSchema,
  /** Names this plan; applying checks the switch still gives the same one. */
  planHash: z.string(),
});

export type SetupPrepared = z.infer<typeof preparedSchema>;

/*------ Applying ------*/
export const SETUP_STEPS = [
  "check",
  "access",
  "reach",
  "apply",
  "verify",
  "rollback",
  "activate",
  "archive",
  "syslog",
  "finished",
] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

const stepEventSchema = z.object({
  step: z.enum(SETUP_STEPS),
  status: z.enum(["running", "done", "warning", "failed", "skipped"]),
  /** What went wrong or what to know, already worded. */
  detail: z.string().nullable(),
  /** The lines typed in this step, secrets hidden. */
  lines: z.array(z.string()),
});

export type SetupStepEvent = z.infer<typeof stepEventSchema>;

/*===== Errors =====*/
const notFoundErrors = { NOT_FOUND: { message: "Device not found.", data: errorDataSchema } };
const setupErrors = {
  // MONITOR_ADDRESS is empty, or (activating) the monitor's own account isn't set.
  NOT_CONFIGURED: { message: "The setup page is off.", data: errorDataSchema },
  /** The switch couldn't be read or changed; `data.errors[0]` says why (never the password). */
  SWITCH_FAILED: { message: "The switch could not be read.", data: errorDataSchema },
};
const adminErrors = { ...commonErrors, ...authErrors, ...roleErrors };

const credentialsSchema = {
  deviceId: idSchema,
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(128),
};

/*===== Procedures =====*/
export const setupDevicesContract = oc.errors(adminErrors).output(
  z.object({
    settings: settingsSchema,
    devices: z.array(waitingDeviceSchema),
    incomplete: z.array(incompleteDeviceSchema),
  }),
);

export const setupDeviceContract = oc
  .errors({ ...adminErrors, ...notFoundErrors })
  .input(z.strictObject({ deviceId: idSchema }))
  .output(z.object({ settings: settingsSchema, device: setupDeviceSchema }));

export const setupPrepareContract = oc
  .errors({ ...adminErrors, ...notFoundErrors, ...setupErrors })
  .input(z.strictObject({ ...credentialsSchema, clock: z.boolean() }))
  .output(preparedSchema);

export const setupRunContract = oc
  .errors({ ...adminErrors, ...notFoundErrors, ...setupErrors })
  .input(z.strictObject({ ...credentialsSchema, clock: z.boolean(), planHash: z.string().max(128) }))
  .output(asyncIteratorObject(stepEventSchema));

export const setupSaveContract = oc
  .errors({ ...adminErrors, ...notFoundErrors, ...setupErrors })
  .input(z.strictObject(credentialsSchema))
  .output(z.object({ unsaved: z.boolean().nullable() }));

/**
 * Starts monitoring a device that should already have the monitor's lines: the monitor signs in with its own account
 * first (`SWITCH_FAILED` when it can't) and returns the template's sections still missing. Run again on a monitored
 * device, it checks the switch again.
 */
export const setupActivateContract = oc
  .errors({ ...adminErrors, ...notFoundErrors, ...setupErrors })
  .input(z.strictObject({ deviceId: idSchema }))
  .output(z.object({ missing: z.array(z.enum(SETUP_SECTIONS)) }));

export const setupContract = {
  devices: setupDevicesContract,
  device: setupDeviceContract,
  prepare: setupPrepareContract,
  // Not `apply`: the client is a function, and `client.setup.apply` would be `Function.prototype.apply`.
  run: setupRunContract,
  save: setupSaveContract,
  activate: setupActivateContract,
};
