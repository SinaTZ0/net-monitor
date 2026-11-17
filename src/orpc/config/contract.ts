import { oc } from "@orpc/contract";
import { z } from "zod";

import { CONFIG_TRIGGERS } from "#/lib/network-constants";
import { commonErrors, errorDataSchema } from "#/orpc/errors";
import { authErrors, roleErrors } from "#/orpc/middleware/auth/auth.errors";

/*===== Config Archive =====*/
// `/configs` and `/configs/$deviceId` (PLAN.md 3.5, 3.7): every switch's running-config versions, the diff between any
// two, and an admin's "fetch now". Admins only: the configs hold the switches' passwords (masked unless asked).

const idSchema = z.int().positive();

/*------ Devices ------*/
const archiveDeviceSchema = z.object({
  id: z.int(),
  name: z.string(),
  mgmtIp: z.string(),
  buildingName: z.string().nullable(),
  sshEnabled: z.boolean(),
  versionCount: z.number().nullable(),
  /** When the latest version was fetched: the last time the config was seen to change. */
  lastChangeAt: z.date().nullable(),
  attemptedAt: z.date().nullable(),
  succeededAt: z.date().nullable(),
  error: z.string().nullable(),
  /** Its running-config differs from its startup-config; null when that's unknown. */
  unsaved: z.boolean().nullable(),
  /** It offered another SSH host key than the pinned one, and isn't read until an admin trusts it. */
  hostKeyChanged: z.boolean(),
});

export type ArchiveDevice = z.infer<typeof archiveDeviceSchema>;

const devicesSchema = z.object({
  /** Whether the archive has an account to sign in with (`SWITCH_SSH_USER` and `SWITCH_SSH_PASSWORD`). */
  configured: z.boolean(),
  devices: z.array(archiveDeviceSchema),
});

/*------ One Device ------*/
const changeSchema = z.object({
  eventId: z.int(),
  at: z.date(),
  actorUser: z.string().nullable(),
  actorIp: z.string().nullable(),
  commands: z.array(z.string()),
  /** Found by a fetch, with no syslog about it. */
  unlogged: z.boolean(),
});

export type ConfigChange = z.infer<typeof changeSchema>;

const versionSchema = z.object({
  id: z.int(),
  fetchedAt: z.date(),
  trigger: z.enum(CONFIG_TRIGGERS),
  sha256: z.string(),
  /** Since the version before it; null on the device's first. */
  linesAdded: z.int().nullable(),
  linesRemoved: z.int().nullable(),
  /** The recorded changes this version is the first to hold. */
  changes: z.array(changeSchema),
});

export type ConfigVersionItem = z.infer<typeof versionSchema>;

const overviewSchema = z.object({
  device: z.object({ id: z.int(), name: z.string(), mgmtIp: z.string(), sshEnabled: z.boolean() }),
  configured: z.boolean(),
  status: z
    .object({
      attemptedAt: z.date(),
      succeededAt: z.date().nullable(),
      error: z.string().nullable(),
      /** The pinned SSH host key (`SHA256:…`); null before the first fetch that worked. */
      hostKey: z.string().nullable(),
      /** Another key the switch offered, refused until an admin trusts it. */
      offeredHostKey: z.string().nullable(),
      /** What the running-config (version `versionId`, the latest) has that the startup-config lacks; null when saved. */
      unsaved: z.object({ added: z.int(), removed: z.int(), versionId: z.int() }).nullable(),
    })
    .nullable(),
  /** Newest first, at most `VERSION_LIST_LIMIT`. */
  versions: z.array(versionSchema),
  /** Changes newer than every version: their fetch hasn't run yet. */
  pending: z.array(changeSchema),
  /** With `eventId`: the version that holds that change, or null while its fetch hasn't run. */
  eventVersionId: z.int().nullable(),
});

export type ConfigOverview = z.infer<typeof overviewSchema>;

/*------ Diff ------*/
const diffLineSchema = z.object({
  kind: z.enum(["same", "added", "removed"]),
  text: z.string(),
  oldNo: z.int().nullable(),
  newNo: z.int().nullable(),
});

export type ConfigDiffLine = z.infer<typeof diffLineSchema>;

const versionRefSchema = z.object({ id: z.int(), fetchedAt: z.date() });

const diffSchema = z.object({
  /**
   * Null when `to` is the device's first version: the diff is then its whole text, unchanged. `startup`: the
   * startup-config, read at `fetchedAt`.
   */
  from: z
    .discriminatedUnion("kind", [
      versionRefSchema.extend({ kind: z.literal("version") }),
      z.object({ kind: z.literal("startup"), fetchedAt: z.date() }),
    ])
    .nullable(),
  to: versionRefSchema,
  added: z.int(),
  removed: z.int(),
  hunks: z.array(
    z.object({
      lines: z.array(diffLineSchema),
      /** Unchanged lines folded away before the hunk. */
      skipped: z.int(),
      /** The config block the hunk's first change is in, when the hunk doesn't show its header. */
      section: z.string().nullable(),
    }),
  ),
  /** Unchanged lines folded away after the last hunk. */
  trailing: z.int(),
});

export type ConfigDiffResult = z.infer<typeof diffSchema>;

/*===== Errors =====*/
const notFoundErrors = { NOT_FOUND: { message: "Configuration not found.", data: errorDataSchema } };
const fetchErrors = {
  // The archive has no account: SWITCH_SSH_USER or SWITCH_SSH_PASSWORD is empty.
  NOT_CONFIGURED: { message: "The config archive has no switch account.", data: errorDataSchema },
  /** The switch couldn't be read; `data.errors[0]` says why (never the password). */
  FETCH_FAILED: { message: "The configuration could not be fetched.", data: errorDataSchema },
};
const adminErrors = { ...commonErrors, ...authErrors, ...roleErrors };

/*===== Procedures =====*/
export const configDevicesContract = oc.errors(adminErrors).output(devicesSchema);

export const configOverviewContract = oc
  .errors({ ...adminErrors, ...notFoundErrors })
  .input(z.strictObject({ deviceId: idSchema, eventId: idSchema.optional() }))
  .output(overviewSchema);

export const configDiffContract = oc
  .errors({ ...adminErrors, ...notFoundErrors })
  .input(
    z.strictObject({
      deviceId: idSchema,
      to: idSchema,
      /** The older side; the version before `to` when left out, or the startup-config the last fetch read. */
      from: z.union([idSchema, z.literal("startup")]).optional(),
      /** Show the passwords and community instead of their fingerprints. */
      reveal: z.boolean().default(false),
      /** Every line, not only the changes and the lines around them. */
      full: z.boolean().default(false),
    }),
  )
  .output(diffSchema);

export const configTextContract = oc
  .errors({ ...adminErrors, ...notFoundErrors })
  .input(z.strictObject({ versionId: idSchema, reveal: z.boolean().default(false) }))
  .output(z.object({ deviceName: z.string(), fetchedAt: z.date(), content: z.string() }));

export const configFetchNowContract = oc
  .errors({ ...adminErrors, ...notFoundErrors, ...fetchErrors })
  .input(z.strictObject({ deviceId: idSchema }))
  .output(z.object({ outcome: z.enum(["stored", "unchanged"]), versionId: z.int() }));

export const configTrustHostKeyContract = oc
  .errors({ ...adminErrors, ...notFoundErrors })
  .input(z.strictObject({ deviceId: idSchema }));

export const configFetchAllContract = oc
  .errors({ ...adminErrors, NOT_CONFIGURED: fetchErrors.NOT_CONFIGURED })
  .output(z.object({ queued: z.int() }));

/** Queues a fetch of each selected device the archive reads; `queued` says how many that was. */
export const configFetchSomeContract = oc
  .errors({ ...adminErrors, NOT_CONFIGURED: fetchErrors.NOT_CONFIGURED })
  .input(z.strictObject({ deviceIds: z.array(idSchema).min(1).max(500) }))
  .output(z.object({ queued: z.int() }));

export const configContract = {
  devices: configDevicesContract,
  overview: configOverviewContract,
  diff: configDiffContract,
  text: configTextContract,
  fetchNow: configFetchNowContract,
  trustHostKey: configTrustHostKeyContract,
  fetchAll: configFetchAllContract,
  fetchSome: configFetchSomeContract,
};
