import { asyncIteratorObject, oc } from "@orpc/contract";
import { z } from "zod";

import { DEVICE_KINDS, SETUP_STAGES } from "#/lib/network-constants";
import { commonErrors, errorDataSchema } from "#/orpc/errors";
import { authErrors, roleErrors } from "#/orpc/middleware/auth/auth.errors";
import { SETUP_SECTIONS } from "#/orpc/setup/plan";

/*===== Device Setup =====*/
// The add flow's set-up stage and Fix on a switch's page (PLAN.md 3.10): for a switch that lacks some of the template
// (PLAN.md 4.1), the monitor signs in with its own account, backs the config up, shows the lines the switch lacks, types
// them once an admin agrees, checks them, and monitors it with them. Saving to the startup-config is a separate step.

const idSchema = z.int().positive();

const settingsSchema = z.object({
  /** `MONITOR_ADDRESS`: empty turns setting up off (the add flow's set-up stage, Fix). */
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
  buildingName: z.string().nullable(),
  model: z.string().nullable(),
  osVersion: z.string().nullable(),
  serial: z.string().nullable(),
  /** Where the add flow stopped; null once finished (`/devices/add`). */
  setupStage: z.enum(SETUP_STAGES).nullable(),
  /** Polled over SNMP: the switch has the monitor's SNMP user and lets it in. */
  snmpEnabled: z.boolean(),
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

/*------ Checking Several ------*/
export const CHECK_OUTCOMES = [
  /** Signed in; the switch has the whole template. */
  "complete",
  /** Signed in; `missing` lists the sections it still lacks. */
  "missing",
  /** The monitor couldn't sign in or read it: `reason` says why (English, never a password). */
  "failed",
  /** No longer stored. */
  "not-found",
] as const;
export type CheckOutcome = (typeof CHECK_OUTCOMES)[number];

const checkResultSchema = z.object({
  deviceId: z.int(),
  outcome: z.enum(CHECK_OUTCOMES),
  missing: z.array(sectionSchema),
  reason: z.string(),
});

export type SetupCheckResult = z.infer<typeof checkResultSchema>;

/*===== Errors =====*/
const notFoundErrors = { NOT_FOUND: { message: "Device not found.", data: errorDataSchema } };
const setupErrors = {
  // MONITOR_ADDRESS is empty, or the monitor's own account isn't set.
  NOT_CONFIGURED: { message: "The setup page is off.", data: errorDataSchema },
  /** The switch couldn't be read or changed; `data.errors[0]` says why (never the password). */
  SWITCH_FAILED: { message: "The switch could not be read.", data: errorDataSchema },
};
const adminErrors = { ...commonErrors, ...authErrors, ...roleErrors };

/*===== Procedures =====*/
/** What the server's environment gives the setup: shown on the devices page and each device's setup. */
export const setupSettingsContract = oc.errors(adminErrors).output(settingsSchema);

export const setupDeviceContract = oc
  .errors({ ...adminErrors, ...notFoundErrors })
  .input(z.strictObject({ deviceId: idSchema }))
  .output(z.object({ settings: settingsSchema, device: setupDeviceSchema }));

export const setupPrepareContract = oc
  .errors({ ...adminErrors, ...notFoundErrors, ...setupErrors })
  .input(z.strictObject({ deviceId: idSchema, clock: z.boolean() }))
  .output(preparedSchema);

export const setupRunContract = oc
  .errors({ ...adminErrors, ...notFoundErrors, ...setupErrors })
  .input(z.strictObject({ deviceId: idSchema, clock: z.boolean(), planHash: z.string().max(128) }))
  .output(asyncIteratorObject(stepEventSchema));

export const setupSaveContract = oc
  .errors({ ...adminErrors, ...notFoundErrors, ...setupErrors })
  .input(z.strictObject({ deviceId: idSchema }))
  .output(z.object({ unsaved: z.boolean().nullable() }));

/**
 * Checks a monitored switch again: the monitor signs in with its own account (`SWITCH_FAILED` when it can't) and returns
 * the template's sections still missing.
 */
export const setupActivateContract = oc
  .errors({ ...adminErrors, ...notFoundErrors, ...setupErrors })
  .input(z.strictObject({ deviceId: idSchema }))
  .output(z.object({ missing: z.array(z.enum(SETUP_SECTIONS)) }));

/**
 * Checks several switches again, as `activate` does each (the devices page's selection), a few at a time; each one's
 * outcome streams as soon as it is known. Closing the stream starts no more. `NOT_CONFIGURED` (before any) when the
 * monitor's own account isn't set.
 */
export const setupCheckManyContract = oc
  .errors({ ...adminErrors, NOT_CONFIGURED: setupErrors.NOT_CONFIGURED })
  .input(z.strictObject({ deviceIds: z.array(idSchema).min(1).max(500) }))
  .output(asyncIteratorObject(checkResultSchema));

export const setupContract = {
  settings: setupSettingsContract,
  device: setupDeviceContract,
  prepare: setupPrepareContract,
  // Not `apply`: the client is a function, and `client.setup.apply` would be `Function.prototype.apply`.
  run: setupRunContract,
  save: setupSaveContract,
  activate: setupActivateContract,
  checkMany: setupCheckManyContract,
};
