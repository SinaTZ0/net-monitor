import { isIP } from "node:net";

import { z } from "zod";

import {
  AREA_KINDS,
  DEVICE_ICONS,
  DEVICE_KINDS,
  DEVICE_SIDES,
  DEVICE_SOURCES,
  LINK_KINDS,
  LINK_SIDES,
} from "#/lib/network-constants";

/*===== Topology File =====*/
// The file `pnpm db:seed:topology` loads (PLAN.md 3.9): buildings with their floors, devices and links. The real one,
// `topology/topology.json`, is the reviewed output of discovery; `topology/simulated.json` is a made-up network for
// development without the switches (PLAN.md 6). Rows refer to each other by name, so the file reads and diffs like
// the network it describes, and the seed resolves names to ids.

const point = z.object({ x: z.number(), y: z.number() });
const box = z.object({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() });
const name = z.string().trim().min(1);

const areaSchema = z.object({
  name,
  kind: z.enum(AREA_KINDS).default("floor"),
  /** Higher floors get higher numbers; the map draws them from the top. */
  sort: z.int().default(0),
  /** The area's group box on the building map. Null: laid out automatically. */
  box: box.nullable().default(null),
});

const buildingSchema = z.object({
  name,
  sort: z.int().default(0),
  /** Where the building's box sits on the campus view. */
  map: point.nullable().default(null),
  areas: z.array(areaSchema).default([]),
});

const deviceSchema = z.object({
  /** The switch's hostname, or a name given by hand. Unique in the file: links and parents refer to it. */
  name,
  kind: z.enum(DEVICE_KINDS),
  /** An other device's icon (`wifi` for an access point); null draws the default box. */
  icon: z.enum(DEVICE_ICONS).nullable().default(null),
  mgmtIp: z.string().refine((value) => isIP(value) !== 0, { error: "not an IP address" }),
  building: name,
  area: name.nullable().default(null),
  side: z.enum(DEVICE_SIDES).nullable().default(null),
  /** The next device toward the core (PLAN.md 3.3), by name. */
  parent: name.nullable().default(null),
  model: z.string().nullable().default(null),
  osVersion: z.string().nullable().default(null),
  snmpEnabled: z.boolean().default(false),
  sshEnabled: z.boolean().default(false),
  /** Relative to its area's box. Null: laid out automatically. */
  position: point.nullable().default(null),
  source: z.enum(DEVICE_SOURCES).default("manual"),
  notes: z.string().default(""),
});

const linkSchema = z
  .object({
    /** The downstream end, by device name: the end farther from the core. */
    a: name,
    aPort: name,
    /** The upstream end, or null with `bLabel` for a link that leaves what is monitored. */
    b: name.nullable().default(null),
    bLabel: z.string().nullable().default(null),
    /** Null when nobody knows the port yet (the "?" ports on the diagram). */
    bPort: z.string().nullable().default(null),
    kind: z.enum(LINK_KINDS),
    measureSide: z.enum(LINK_SIDES).default("a"),
    speedOverrideMbps: z.int().positive().nullable().default(null),
    members: z
      .object({ a: z.array(z.string()), b: z.array(z.string()) })
      .nullable()
      .default(null),
  })
  .refine((link) => link.b !== null || link.bLabel !== null, { error: "a link needs `b` or `bLabel`" });

/** The values that occur more than once. */
function repeated(values: string[]): string[] {
  return values.filter((value, index) => values.indexOf(value) !== index);
}

export const topologyFileSchema = z
  .object({
    buildings: z.array(buildingSchema),
    devices: z.array(deviceSchema),
    links: z.array(linkSchema),
  })
  .superRefine((file, context) => {
    /*------ Names Resolve ------*/
    const issue = (message: string) => context.addIssue({ code: "custom", message });

    for (const value of repeated(file.buildings.map((building) => building.name))) issue(`building "${value}" twice`);
    for (const value of repeated(file.devices.map((device) => device.name))) issue(`device "${value}" twice`);
    for (const value of repeated(file.devices.map((device) => device.mgmtIp))) issue(`address ${value} twice`);
    for (const value of repeated(file.links.map((link) => `${link.a} ${link.aPort}`))) issue(`link "${value}" twice`);

    const areas = new Map(file.buildings.map((building) => [building.name, building.areas.map((area) => area.name)]));
    const devices = new Set(file.devices.map((device) => device.name));
    for (const device of file.devices) {
      const inBuilding = areas.get(device.building);
      if (!inBuilding) issue(`${device.name}: no building "${device.building}"`);
      else if (device.area !== null && !inBuilding.includes(device.area))
        issue(`${device.name}: no area "${device.area}" in "${device.building}"`);
      if (device.parent !== null && !devices.has(device.parent))
        issue(`${device.name}: no parent device "${device.parent}"`);
    }
    for (const link of file.links) {
      if (!devices.has(link.a)) issue(`link ${link.a} ${link.aPort}: no device "${link.a}"`);
      if (link.b !== null && !devices.has(link.b)) issue(`link ${link.a} ${link.aPort}: no device "${link.b}"`);
    }
  });

export type TopologyFile = z.infer<typeof topologyFileSchema>;
