import type { Database } from "#/db/client.server";
import { DEVICE_KINDS } from "#/lib/network-constants";
import type { DeviceKind, DeviceSide, DeviceState, EventType } from "#/lib/network-constants";
import type { DeviceDetail, DevicePort } from "#/orpc/device/contract";
import {
  findDeviceLinks,
  findDeviceNames,
  findDeviceSummary,
  findPorts,
  findRecentEvents,
} from "#/orpc/device/repository";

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

/** Every device's ID, name and kind, by name. */
export async function listDevices({ db }: { db: Database }) {
  const rows = await findDeviceNames({ db });
  return rows.map((row) => ({
    ...row,
    kind: DEVICE_KINDS.includes(row.kind as DeviceKind) ? (row.kind as DeviceKind) : "other",
  }));
}
