import { oc } from "@orpc/contract";
import { z } from "zod";

import { commonErrors, errorDataSchema } from "#/orpc/errors";
import { authErrors, roleErrors } from "#/orpc/middleware/auth/auth.errors";

/*===== Topology Check =====*/
// `/settings/topology` (PLAN.md 3.9): where CDP disagrees with the links, for an admin to accept or ignore.

const refSchema = z.object({ id: z.int(), name: z.string() });

const changeSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("move_port"),
    linkId: z.int(),
    side: z.enum(["a", "b"]),
    device: refSchema,
    from: z.string().nullable(),
    to: z.string(),
  }),
  z.object({
    kind: z.literal("add_link"),
    aDeviceId: z.int(),
    aPort: z.string(),
    bDeviceId: z.int(),
    bPort: z.string(),
    linkKind: z.enum(["uplink", "chain", "ap"]),
  }),
]);

const findingSchema = z.object({
  key: z.string(),
  kind: z.enum(["port", "missing_link", "unknown", "silent"]),
  device: refSchema,
  localPort: z.string().nullable(),
  neighbor: z
    .object({
      name: z.string(),
      ip: z.string().nullable(),
      port: z.string().nullable(),
      platform: z.string().nullable(),
    })
    .nullable(),
  peer: refSchema.nullable(),
  linkId: z.int().nullable(),
  change: changeSchema.nullable(),
});

export type TopologyFinding = z.infer<typeof findingSchema>;

const driftSchema = z.object({
  /** Differences nobody ignored, in the order CDP reported them. */
  findings: z.array(findingSchema),
  ignored: z.array(z.object({ key: z.string(), summary: z.string(), ignoredAt: z.date() })),
  /** When the switches' CDP was last read; null before the first read. */
  readAt: z.date().nullable(),
});

export type TopologyDrift = z.infer<typeof driftSchema>;

const keyInputSchema = z.strictObject({ key: z.string().min(1).max(300) });

/*===== Errors =====*/
const findingErrors = {
  // The difference is gone (someone else fixed it, or CDP changed) or can't be accepted.
  NOT_FOUND: { message: "That difference is no longer there.", data: errorDataSchema },
  CONFLICT: { message: "Another link already uses that port.", data: errorDataSchema },
};

/*===== Procedures =====*/
const adminErrors = { ...commonErrors, ...authErrors, ...roleErrors };

export const topologyDriftContract = oc.errors(adminErrors).output(driftSchema);

export const topologyAcceptContract = oc
  .errors({ ...adminErrors, ...findingErrors })
  .input(keyInputSchema)
  .output(z.void());

export const topologyIgnoreContract = oc
  .errors({ ...adminErrors, NOT_FOUND: findingErrors.NOT_FOUND })
  .input(keyInputSchema.extend({ summary: z.string().min(1).max(500) }))
  .output(z.void());

export const topologyRestoreContract = oc.errors(adminErrors).input(keyInputSchema).output(z.void());

export const topologyContract = {
  drift: topologyDriftContract,
  accept: topologyAcceptContract,
  ignore: topologyIgnoreContract,
  restore: topologyRestoreContract,
};
