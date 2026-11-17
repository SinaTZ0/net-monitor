import { cdpHostname, shortPortName } from "#/lib/port-names";
import type { DeviceKind } from "#/lib/network-constants";
import type { DeviceEditOptions, UpstreamChoice } from "#/orpc/device/contract";

/*===== Upstream Choices =====*/
// Pure: which devices the edit sheet offers as a device's upstream one. First the ones CDP shows next to it, with the
// ports between them, since the upstream device is a neighbour on the way to the core; then every other device, for a
// neighbour that doesn't speak CDP or a CDP read that hasn't run yet. An access point is never upstream.

type ChoiceDevice = { id: number; name: string; kind: DeviceKind; mgmtIp: string; parentDeviceId: number | null };

type Neighbor = {
  deviceId: number;
  localPort: string;
  remoteDeviceId: string;
  remoteIp: string | null;
  remotePort: string | null;
};

const byNameOrder = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/**
 * The devices whose upstream chain passes through `deviceId`, and the device itself: none of them can be its upstream
 * device, or the chain would never reach the core.
 */
export function devicesBelow({
  deviceId,
  parents,
}: {
  deviceId: number;
  parents: ReadonlyMap<number, number | null>;
}): Set<number> {
  const below = new Set<number>([deviceId]);
  for (const id of parents.keys()) {
    const seen = new Set<number>();
    for (let at: number | null | undefined = id; at != null && !seen.has(at); at = parents.get(at)) {
      if (at === deviceId) {
        below.add(id);
        break;
      }
      seen.add(at);
    }
  }
  return below;
}

/**
 * The edit sheet's upstream choices for `deviceId`, from the current CDP entries of every switch: what it reports
 * itself, and what the others report about it (a device that isn't polled, a core, has only the other side).
 */
export function upstreamChoices({
  deviceId,
  devices,
  neighbors,
}: {
  deviceId: number;
  devices: ChoiceDevice[];
  neighbors: Neighbor[];
}): Pick<DeviceEditOptions, "neighbours" | "strangers" | "others"> {
  const byId = new Map(devices.map((entry) => [entry.id, entry]));
  const byName = new Map(devices.map((entry) => [entry.name.toLowerCase(), entry]));
  const byIp = new Map(devices.map((entry) => [entry.mgmtIp, entry]));
  const self = byId.get(deviceId);
  const below = devicesBelow({ deviceId, parents: new Map(devices.map((entry) => [entry.id, entry.parentDeviceId])) });
  const peerOf = (entry: Neighbor) =>
    byName.get(cdpHostname(entry.remoteDeviceId).toLowerCase()) ??
    (entry.remoteIp ? byIp.get(entry.remoteIp) : undefined);

  /*------ CDP, Both Ways ------*/
  const found = new Map<number, { localPort: string | null; remotePort: string | null }>();
  const strangers: DeviceEditOptions["strangers"] = [];
  for (const entry of neighbors) {
    const peer = peerOf(entry);
    if (entry.deviceId === deviceId) {
      if (!peer) {
        strangers.push({
          name: cdpHostname(entry.remoteDeviceId),
          localPort: entry.localPort,
          remotePort: entry.remotePort,
        });
      } else if (peer.id !== deviceId) {
        // Its own report wins: it names both ports.
        found.set(peer.id, { localPort: entry.localPort, remotePort: entry.remotePort });
      }
    } else if (self && peer?.id === deviceId && !found.has(entry.deviceId)) {
      found.set(entry.deviceId, {
        localPort: entry.remotePort ? shortPortName(entry.remotePort) : null,
        remotePort: entry.localPort,
      });
    }
  }

  /*------ Choices ------*/
  type Ports = Pick<UpstreamChoice, "localPort" | "remotePort">;
  const choice = (entry: ChoiceDevice, ports: Ports = { localPort: null, remotePort: null }): UpstreamChoice => ({
    deviceId: entry.id,
    name: entry.name,
    kind: entry.kind,
    ...ports,
    below: below.has(entry.id),
  });
  const neighbours = [...found]
    .flatMap(([id, ports]) => {
      const entry = byId.get(id);
      return entry && entry.kind !== "ap" ? [choice(entry, ports)] : [];
    })
    .toSorted(byNameOrder);
  const others = devices
    .filter((entry) => entry.id !== deviceId && entry.kind !== "ap" && !found.has(entry.id))
    .map((entry) => choice(entry))
    .toSorted(byNameOrder);
  return { neighbours, strangers: strangers.toSorted(byNameOrder), others };
}
