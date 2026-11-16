import type { Database } from "#/db/client.server";
import { issuesToErrorData } from "#/lib/schema-issues";
import { DEVICE_KINDS } from "#/lib/network-constants";
import type { DeviceKind, DeviceSide, DeviceState, EventType } from "#/lib/network-constants";
import type { DeviceCreateInput, DeviceDetail, DeviceFormOptions, DevicePort } from "#/orpc/device/contract";
import {
  areaInBuilding,
  buildingExists,
  deviceExists,
  findDeviceByIp,
  findDeviceLinks,
  findDeviceNames,
  findDeviceSummary,
  findFormOptions,
  findPorts,
  findRecentEvents,
  insertDevice,
} from "#/orpc/device/repository";
import { deviceFieldsSchema } from "#/orpc/device/validation";
import { m } from "#/paraglide/messages";

/*===== Device Detail =====*/
const RECENT_EVENTS = 20;

/** `Gi0/2` before `Gi0/10`; physical ports first, then port-channels, then VLANs. */
function portOrder(name: string): [number, string] {
  const group = name.startsWith("Po") ? 1 : name.startsWith("Vl") ? 2 : 0;
  return [group, name];
}
const collator = new Intl.Collator("en", { numeric: true });

/** The device page in one call: the device, its ports with their links and traffic now, and its latest events. */
export async function readDeviceDetail({
  db,
  deviceId,
}: {
  db: Database;
  deviceId: number;
}): Promise<{ kind: "success"; detail: DeviceDetail } | { kind: "not-found" }> {
  const summary = await findDeviceSummary({ db, deviceId });
  if (!summary) return { kind: "not-found" };
  const [ports, links, events] = await Promise.all([
    findPorts({ db, deviceId }),
    findDeviceLinks({ db, deviceId }),
    findRecentEvents({ db, deviceId, limit: RECENT_EVENTS }),
  ]);

  /*------ Each Port's Far End ------*/
  // A link names this device's port on its own end; a port-channel's members point at the same far end.
  const peers = new Map<string, DevicePort["peer"]>();
  let uplinkPort: string | null = null;
  for (const row of links) {
    const mine = row.aDeviceId === deviceId ? "a" : "b";
    const port = mine === "a" ? row.aPort : row.bPort;
    const peer =
      mine === "a"
        ? { linkId: row.id, deviceId: row.bDeviceId, name: row.bName ?? row.bLabel ?? "?", port: row.bPort }
        : { linkId: row.id, deviceId: row.aDeviceId, name: row.aName, port: row.aPort };
    for (const name of [port, ...(row.members?.[mine] ?? [])]) if (name) peers.set(name, peer);
    if (port && peer.deviceId !== null && peer.deviceId === summary.parentDeviceId) uplinkPort = port;
  }

  const sorted = ports.toSorted((a, b) => {
    const [groupA, nameA] = portOrder(a.name);
    const [groupB, nameB] = portOrder(b.name);
    return groupA - groupB || collator.compare(nameA, nameB);
  });

  const { parentDeviceId: _parent, ...device } = summary;
  return {
    kind: "success",
    detail: {
      device: {
        ...device,
        kind: device.kind as DeviceKind,
        side: device.side as DeviceSide | null,
        state: (device.state ?? "unknown") as DeviceState,
        since: device.since ?? null,
        rttMs: device.rttMs ?? null,
        lastPingAt: device.lastPingAt ?? null,
        lastSnmpAt: device.lastSnmpAt ?? null,
        uptimeSeconds: device.uptimeSeconds ?? null,
      },
      ports: sorted.map(({ ifIndex: _ifIndex, ...port }) => ({ ...port, peer: peers.get(port.name) ?? null })),
      uplinkPortId: sorted.find((port) => port.name === uplinkPort)?.id ?? null,
      events: events.map((row) => ({ ...row, type: row.type as EventType })),
    },
  };
}

/** A stored kind as one the app knows; a value written by hand into the database counts as `other`. */
const knownKind = (kind: string): DeviceKind =>
  DEVICE_KINDS.includes(kind as DeviceKind) ? (kind as DeviceKind) : "other";

/** Every device's ID, name and kind, by name. */
export async function listDevices({ db }: { db: Database }) {
  const rows = await findDeviceNames({ db });
  return rows.map((row) => ({ ...row, kind: knownKind(row.kind) }));
}

/*===== Adding a Device =====*/
/** The add form's choices: buildings with their floors, and every device as a possible parent. */
export async function readDeviceFormOptions({ db }: { db: Database }): Promise<DeviceFormOptions> {
  const { buildings, areas, devices } = await findFormOptions({ db });
  return {
    buildings: buildings.map((row) => ({
      ...row,
      areas: areas.filter((entry) => entry.buildingId === row.id).map(({ id, name }) => ({ id, name })),
    })),
    devices: devices.map((row) => ({ ...row, kind: knownKind(row.kind) })),
  };
}

type CreateDeviceResult = { kind: "success"; id: number } | { kind: "invalid"; fields: Record<string, string> };

/** Postgres's unique violation: the address was taken between the check and the insert. */
const isUniqueViolation = (error: unknown) =>
  typeof error === "object" && error !== null && "cause" in error
    ? (error.cause as { code?: string } | undefined)?.code === "23505"
    : (error as { code?: string } | null)?.code === "23505";

/**
 * Stores a device an admin typed in (`source` `manual`). The collector picks it up on its next round: pinged always,
 * polled over SNMP and fetched over SSH only when those are on. Without a floor it waits in the map's devices panel.
 *
 * @returns `invalid` with per-field messages: a name or address that breaks a rule, an address another device has, a
 * building, floor or parent that doesn't exist or doesn't fit.
 */
export async function createDevice({
  db,
  input,
}: {
  db: Database;
  input: DeviceCreateInput;
}): Promise<CreateDeviceResult> {
  const parsed = deviceFieldsSchema.safeParse(input);
  if (!parsed.success) return { kind: "invalid", fields: issuesToErrorData(parsed.error.issues).fields };
  const { name, mgmtIp, model } = parsed.data;

  /*------ References ------*/
  const [building, area, parent, taken] = await Promise.all([
    buildingExists({ db, buildingId: input.buildingId }),
    input.areaId === null ? true : areaInBuilding({ db, areaId: input.areaId, buildingId: input.buildingId }),
    input.parentDeviceId === null ? true : deviceExists({ db, deviceId: input.parentDeviceId }),
    findDeviceByIp({ db, mgmtIp }),
  ]);
  const fields: Record<string, string> = {};
  if (!building) fields.buildingId = m.device_error_building();
  else if (!area) fields.areaId = m.device_error_area();
  if (!parent) fields.parentDeviceId = m.device_error_parent();
  if (taken) fields.mgmtIp = m.device_error_ip_taken({ name: taken.name });
  if (Object.keys(fields).length > 0) return { kind: "invalid", fields };

  /*------ Row ------*/
  try {
    const row = await insertDevice({
      db,
      values: {
        name,
        mgmtIp,
        model,
        kind: input.kind,
        buildingId: input.buildingId,
        areaId: input.areaId,
        parentDeviceId: input.parentDeviceId,
        pending: input.pending,
        // The setup page turns them on once the switch has the monitor's account and SNMP user.
        snmpEnabled: !input.pending && input.snmpEnabled,
        sshEnabled: !input.pending && input.sshEnabled,
        source: "manual",
      },
    });
    return { kind: "success", id: row.id };
  } catch (error) {
    if (isUniqueViolation(error)) return { kind: "invalid", fields: { mgmtIp: m.device_error_ip_in_use() } };
    throw error;
  }
}
