import { oc } from "@orpc/contract";
import { z } from "zod";

import {
  AREA_KINDS,
  DEVICE_ICONS,
  DEVICE_KINDS,
  DEVICE_SIDES,
  DEVICE_STATES,
  LINK_KINDS,
  LINK_STATES,
} from "#/lib/network-constants";
import { commonErrors, errorDataSchema } from "#/orpc/errors";
import { authErrors, roleErrors } from "#/orpc/middleware/auth/auth.errors";

/*===== Shared Schemas =====*/
const pointSchema = z.object({ x: z.number(), y: z.number() });

/** How many devices are in each state. */
const stateCountsSchema = z.object({
  unknown: z.int(),
  up: z.int(),
  down: z.int(),
  unreachable: z.int(),
  degraded: z.int(),
});

export type StateCounts = z.infer<typeof stateCountsSchema>;

/**
 * A link's traffic now (PLAN.md 3.4): down is away from the core, up toward it, in bits per second. Null when there is
 * no fresh sample: no SNMP on the measured end, that switch down, or the poller stopped.
 */
const linkTrafficSchema = z
  .object({
    downBps: z.number(),
    upBps: z.number(),
    /** What utilisation is measured against: the link's override, else its measured port's speed; null if unknown. */
    speedMbps: z.number().nullable(),
    at: z.date(),
  })
  .nullable();

export type LinkTraffic = z.infer<typeof linkTrafficSchema>;

/*===== Campus =====*/
const campusBuildingSchema = z.object({
  id: z.int(),
  name: z.string(),
  /** Switches and cores. */
  switches: stateCountsSchema,
  /** Other devices: access points, printers, cameras, hubs and the like. */
  others: stateCountsSchema,
});

/** One end of a link between two buildings. */
const campusLinkEndSchema = z.object({
  deviceId: z.int(),
  deviceName: z.string(),
  buildingId: z.int(),
  port: z.string().nullable(),
  state: z.enum(DEVICE_STATES),
});

const campusSchema = z.object({
  /** In the order the campus view lays them out (`building.sort`, then name). */
  buildings: z.array(campusBuildingSchema),
  /** Links whose two ends are in different buildings. */
  links: z.array(z.object({ id: z.int(), a: campusLinkEndSchema, b: campusLinkEndSchema, traffic: linkTrafficSchema })),
});

export type Campus = z.infer<typeof campusSchema>;

/*===== Snapshot =====*/
const mapAreaSchema = z.object({
  id: z.int(),
  name: z.string(),
  kind: z.enum(AREA_KINDS),
  sort: z.int(),
  /** The area's box in canvas units; null until laid out (the page lays it out automatically). */
  box: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }).nullable(),
});

export type MapArea = z.infer<typeof mapAreaSchema>;

const mapDeviceSchema = z.object({
  id: z.int(),
  name: z.string(),
  kind: z.enum(DEVICE_KINDS),
  mgmtIp: z.string(),
  /** An other device's icon; null for the default. */
  icon: z.enum(DEVICE_ICONS).nullable(),
  /** Null for a device at a link's far end that isn't in a building yet. */
  buildingId: z.int().nullable(),
  areaId: z.int().nullable(),
  side: z.enum(DEVICE_SIDES).nullable(),
  parentDeviceId: z.int().nullable(),
  model: z.string().nullable(),
  osVersion: z.string().nullable(),
  /** Relative to its area's box, or to the canvas when it has no area. Null until laid out. */
  position: pointSchema.nullable(),
  state: z.enum(DEVICE_STATES),
  /** When it entered `state`; null before the collector first saw it. */
  since: z.date().nullable(),
  rttMs: z.number().nullable(),
  lastPingAt: z.date().nullable(),
  /** Logins, failed logins and configuration changes in the last hour, not the monitor's own: the node's badges. */
  activity: z.object({ logins: z.int(), failedLogins: z.int(), changes: z.int() }),
});

export type MapDevice = z.infer<typeof mapDeviceSchema>;

const mapLinkSchema = z.object({
  id: z.int(),
  aDeviceId: z.int(),
  aPort: z.string(),
  bDeviceId: z.int().nullable(),
  bLabel: z.string().nullable(),
  bPort: z.string().nullable(),
  kind: z.enum(LINK_KINDS),
  members: z.object({ a: z.array(z.string()), b: z.array(z.string()) }).nullable(),
  traffic: linkTrafficSchema,
  state: z.enum(LINK_STATES),
  /** When a `down` link was last seen up, to within a fast poll; null in every other state. */
  downSince: z.date().nullable(),
});

export type MapLink = z.infer<typeof mapLinkSchema>;

export const mapSnapshotSchema = z.object({
  building: z.object({ id: z.int(), name: z.string() }),
  /** Every building, for the links that leave this one. */
  buildings: z.array(z.object({ id: z.int(), name: z.string() })),
  areas: z.array(mapAreaSchema),
  /** This building's devices, and the other buildings' devices its links end at (their `buildingId` tells them apart). */
  devices: z.array(mapDeviceSchema),
  /** Every link with at least one end in this building. */
  links: z.array(mapLinkSchema),
});

export type MapSnapshot = z.infer<typeof mapSnapshotSchema>;

const buildingIdInputSchema = z.strictObject({ buildingId: z.int().positive() });

/*===== Save Positions =====*/
// Structure only; the service keeps the rows to the building's own areas and devices.
const savePositionsInputSchema = z.strictObject({
  buildingId: z.int().positive(),
  areas: z
    .array(
      z.strictObject({
        id: z.int().positive(),
        x: z.number(),
        y: z.number(),
        width: z.number().positive(),
        height: z.number().positive(),
      }),
    )
    .max(500),
  /** Each drawn device's floor (null: on the canvas, off the floors), column and position relative to its floor. */
  devices: z
    .array(
      z.strictObject({
        id: z.int().positive(),
        areaId: z.int().positive().nullable(),
        side: z.enum(DEVICE_SIDES).nullable(),
        x: z.number(),
        y: z.number(),
      }),
    )
    .max(1000),
  /** Devices taken off the map: no floor and no position, so they wait in the devices panel. */
  unplaced: z.array(z.int().positive()).max(1000),
});

export type SavePositionsInput = z.infer<typeof savePositionsInputSchema>;

/*===== Drawn Links =====*/
// An other device's link, drawn in arrange mode: from it to a switch, or to a hub (an other device with the `network`
// icon). Stored with the other device as `a`, with no port there, and the switch's port (when known) as `b`: that
// port's counters give the link's traffic and its status the link's state. One switch port may take several (a hub or
// a dumb switch between them). The network tree then hangs the device from that end.
const addLinkInputSchema = z.strictObject({
  deviceId: z.int().positive(),
  toDeviceId: z.int().positive(),
  /** The switch's port; null when it isn't known, or the far end is a hub. */
  port: z.string().min(1).max(100).nullable(),
});

export type AddLinkInput = z.infer<typeof addLinkInputSchema>;

/*===== Errors =====*/
const notFoundErrors = {
  NOT_FOUND: { message: "Building not found.", data: errorDataSchema },
};

/*===== Procedures =====*/
export const mapCampusContract = oc.errors({ ...commonErrors, ...authErrors }).output(campusSchema);

export const mapSnapshotContract = oc
  .errors({ ...commonErrors, ...authErrors, ...notFoundErrors })
  .input(buildingIdInputSchema)
  .output(mapSnapshotSchema);

// Admins only: arranging the map changes it for everyone.
export const mapSavePositionsContract = oc
  .errors({ ...commonErrors, ...authErrors, ...roleErrors, ...notFoundErrors })
  .input(savePositionsInputSchema)
  .output(z.void());

/**
 * Links an other device to a switch or hub, in place of the link it had up; then the network tree runs.
 * `INVALID_INPUT` carries the field messages: a device that isn't an other one, a far end that is neither a switch nor
 * a hub, a port the switch doesn't have.
 */
export const mapAddLinkContract = oc
  .errors({ ...commonErrors, ...authErrors, ...roleErrors })
  .input(addLinkInputSchema)
  .output(z.object({ linkId: z.int() }));

/** Removes a link with an other device at one end; then the network tree runs. A link without one isn't removed. */
export const mapRemoveLinkContract = oc
  .errors({ ...commonErrors, ...authErrors, ...roleErrors })
  .input(z.strictObject({ linkId: z.int().positive() }))
  .output(z.object({ removed: z.boolean() }));

export const mapContract = {
  campus: mapCampusContract,
  snapshot: mapSnapshotContract,
  savePositions: mapSavePositionsContract,
  addLink: mapAddLinkContract,
  removeLink: mapRemoveLinkContract,
};
