import { oc } from "@orpc/contract";
import { z } from "zod";

import { DEVICE_ICONS, DEVICE_KINDS, DEVICE_STATES } from "#/lib/network-constants";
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
  z.object({
    kind: z.literal("make_bundle"),
    linkId: z.int().nullable(),
    aDeviceId: z.int(),
    aPort: z.string(),
    bDeviceId: z.int(),
    bPort: z.string(),
    members: z.object({ a: z.array(z.string()), b: z.array(z.string()) }),
    linkKind: z.enum(["uplink", "chain", "ap"]),
  }),
]);

const findingSchema = z.object({
  key: z.string(),
  kind: z.enum(["port", "missing_link", "unknown", "silent", "bundle"]),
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
  /** For `bundle`: the port-channel's cables and the map's links between the two, `device`'s port first. */
  bundle: z
    .object({
      cables: z.array(z.object({ local: z.string(), remote: z.string() })),
      links: z.array(z.object({ local: z.string(), remote: z.string() })),
    })
    .nullable(),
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

/*===== Network Tree =====*/
// `/network-tree`: each device's upstream device as CDP shows it (`buildNetworkTree`), and what keeps the tree from
// being applied while it is incomplete.

const treeNodeSchema = z.object({
  id: z.int(),
  name: z.string(),
  kind: z.enum(DEVICE_KINDS),
  icon: z.enum(DEVICE_ICONS).nullable(),
  state: z.enum(DEVICE_STATES),
  buildingName: z.string().nullable(),
  /** The upstream device stored now. */
  parentDeviceId: z.int().nullable(),
  /** The tree's upstream device: the same as `parentDeviceId` once applied; null with no route. */
  treeParentId: z.int().nullable(),
  /** For a switch, hops to the nearest core (0 for a core); null with no route and for other kinds. */
  hops: z.int().nullable(),
  /** The cables to the tree's upstream device: this device's port, then the upstream device's. */
  ports: z.array(z.object({ local: z.string().nullable(), remote: z.string().nullable() })),
  twoPaths: z.boolean(),
  noRoute: z.boolean(),
});

export type TreeNode = z.infer<typeof treeNodeSchema>;

const treeBlockerSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("no_core") }),
  z.object({ kind: z.literal("no_route"), device: refSchema }),
  z.object({
    kind: z.literal("unknown_switch"),
    device: refSchema,
    localPort: z.string(),
    name: z.string(),
    platform: z.string().nullable(),
  }),
]);

export type TreeBlocker = z.infer<typeof treeBlockerSchema>;

const networkTreeSchema = z.object({
  /** Whether the tree is complete, so it sets the upstream devices. */
  open: z.boolean(),
  blockers: z.array(treeBlockerSchema),
  /** Every device, by name. */
  nodes: z.array(treeNodeSchema),
  /** When the switches' CDP was last read; null before the first read. */
  readAt: z.date().nullable(),
});

export type NetworkTreeView = z.infer<typeof networkTreeSchema>;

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

export const topologyTreeContract = oc.errors({ ...commonErrors, ...authErrors }).output(networkTreeSchema);

export const topologyContract = {
  tree: topologyTreeContract,
  drift: topologyDriftContract,
  accept: topologyAcceptContract,
  ignore: topologyIgnoreContract,
  restore: topologyRestoreContract,
};
