import { cdpHostname, shortPortName } from "#/lib/port-names";
import type { DriftNeighbor } from "#/orpc/topology/drift";

/*===== Network Tree =====*/
// Pure: each device's upstream device, worked out from CDP instead of picked by hand (PLAN.md 3.3). Every core is a
// root and never has an upstream device. A switch hangs from its next hop toward the nearest core, counting a pair of
// switches as neighbours when either side's CDP reports the other. An access point hangs from the switch whose CDP
// sees it, or the switch end of its link; another device from the far end of its link (a switch, or a hub that is
// itself another device, linked on toward a switch).
//
// The tree is applied only when it is complete (the gate): there is a core, every switch has a route to one, and no
// switch reports a neighbour that looks like a switch the monitor doesn't know. Until then every upstream device stays
// as it is. That also freezes it through an outage: a dead switch's CDP entries go stale within hours, it loses its
// route, and the gate closes until it is back.

export type TreeDevice = { id: number; name: string; kind: string; mgmtIp: string; parentDeviceId: number | null };

export type TreeLink = { aDeviceId: number; aPort: string; bDeviceId: number | null; bPort: string | null };

/** A port's speed (`ifHighSpeed`), to prefer the faster of two equal paths. */
export type TreeSpeed = { deviceId: number; ifName: string; speedMbps: number | null };

/** One cable toward the upstream device: this device's port and the upstream device's. */
export type TreePorts = { local: string | null; remote: string | null };

export type TreePlace = {
  deviceId: number;
  /** The upstream device the tree gives it; null for a core, a switch with no route, or nothing to hang from. */
  parentDeviceId: number | null;
  /** For a switch: hops to the nearest core, 0 for a core; null with no route, and for other kinds. */
  hops: number | null;
  /** The cables to the upstream device, several for a port-channel's members. */
  ports: TreePorts[];
  /** Two upstream devices were equally near, and the tie rule picked one. */
  twoPaths: boolean;
  /** A switch with no route to a core: it keeps the gate closed. */
  noRoute: boolean;
};

export type TreeBlocker =
  | { kind: "no_core" }
  | { kind: "no_route"; deviceId: number }
  | {
      kind: "unknown_switch";
      /** The switch that reports it. */
      deviceId: number;
      localPort: string;
      name: string;
      platform: string | null;
      /** The topology check's `unknown:` key: ignoring that finding there lifts this blocker. */
      key: string;
    };

export type TreeChange = { deviceId: number; from: number | null; to: number | null };

export type NetworkTree = {
  /** One per device, in the order given. */
  places: TreePlace[];
  /** Whether the tree is complete, so its upstream devices are applied. */
  open: boolean;
  blockers: TreeBlocker[];
  /**
   * The devices whose stored upstream device differs from the tree's: applied when the gate is open, shown as pending
   * while it is closed. A switch with no route has nothing to change to and isn't listed.
   */
  changes: TreeChange[];
};

/**
 * A CDP platform that is a switch, not a phone, an access point or a camera: `cisco WS-C2960G-24TC-L`,
 * `cisco C9200L-24P-4G`, `cisco C1000-24T-4G-L`, `N9K-C93180YC-EX`. Catalyst 9100 access points (`C9120AXI`) aren't.
 */
const SWITCH_PLATFORM = /WS-C\d|\bC9[2-6]\d{2}|\bC1000|\bIE-\d|\bN[3-9]K-|Nexus/i;

const isSwitchKind = (kind: string) => kind === "switch" || kind === "core";

/*===== Build =====*/

/**
 * Builds the tree from the devices, the current CDP entries (seen in the last hours) and the links.
 *
 * @param ignoredKeys The topology check's ignored findings: an ignored `unknown:` neighbour doesn't block the gate.
 */
export function buildNetworkTree({
  devices,
  neighbors,
  links,
  speeds,
  ignoredKeys,
}: {
  devices: TreeDevice[];
  neighbors: DriftNeighbor[];
  links: TreeLink[];
  speeds: TreeSpeed[];
  ignoredKeys: ReadonlySet<string>;
}): NetworkTree {
  const byId = new Map(devices.map((device) => [device.id, device]));
  const byName = new Map(devices.map((device) => [device.name.toLowerCase(), device]));
  const byIp = new Map(devices.map((device) => [device.mgmtIp, device]));
  const speedOf = new Map(speeds.map((entry) => [`${entry.deviceId}|${entry.ifName}`, entry.speedMbps ?? 0]));
  const blockers: TreeBlocker[] = [];

  /*------ What CDP Shows ------*/
  // Per switch, per neighbouring switch: the cables it reports itself, and the ones the neighbour reports.
  type Side = { own: Map<string, TreePorts>; theirs: Map<string, TreePorts> };
  const adjacent = new Map<number, Map<number, Side>>();
  const sideOf = (from: number, to: number): Side => {
    const peers = adjacent.get(from) ?? new Map<number, Side>();
    adjacent.set(from, peers);
    const side = peers.get(to) ?? { own: new Map(), theirs: new Map() };
    peers.set(to, side);
    return side;
  };
  /** The switches that see each access point, with the cable. */
  const apSeenBy = new Map<number, Array<{ switchId: number; ports: TreePorts }>>();

  for (const entry of neighbors) {
    const device = byId.get(entry.deviceId);
    if (!device || !isSwitchKind(device.kind)) continue;
    const hostname = cdpHostname(entry.remoteDeviceId);
    const peer = byName.get(hostname.toLowerCase()) ?? (entry.remoteIp ? byIp.get(entry.remoteIp) : undefined);
    const remotePort = entry.remotePort ? shortPortName(entry.remotePort) : null;
    if (!peer) {
      const key = `unknown:${device.id}:${entry.localPort}:${hostname}`;
      if (entry.remotePlatform && SWITCH_PLATFORM.test(entry.remotePlatform) && !ignoredKeys.has(key)) {
        blockers.push({
          kind: "unknown_switch",
          deviceId: device.id,
          localPort: entry.localPort,
          name: hostname,
          platform: entry.remotePlatform,
          key,
        });
      }
      continue;
    }
    if (peer.id === device.id) continue;
    if (peer.kind === "ap") {
      const seen = apSeenBy.get(peer.id) ?? [];
      seen.push({ switchId: device.id, ports: { local: remotePort, remote: entry.localPort } });
      apSeenBy.set(peer.id, seen);
      continue;
    }
    if (!isSwitchKind(peer.kind)) continue;
    sideOf(device.id, peer.id).own.set(entry.localPort, { local: entry.localPort, remote: remotePort });
    const theirs = sideOf(peer.id, device.id).theirs;
    theirs.set(remotePort ?? `?${entry.localPort}`, { local: remotePort, remote: entry.localPort });
  }

  /** The cables from `from` to `to`: its own report when it made one (it names its ports), else the other side's. */
  const cables = (from: number, to: number): TreePorts[] => {
    const side = adjacent.get(from)?.get(to);
    if (!side) return [];
    return [...(side.own.size > 0 ? side.own : side.theirs).values()].toSorted((a, b) =>
      (a.local ?? "").localeCompare(b.local ?? ""),
    );
  };
  const mutual = (from: number, to: number) => {
    const side = adjacent.get(from)?.get(to);
    return !!side && side.own.size > 0 && side.theirs.size > 0;
  };
  /** The cables' speed together: a port-channel's members add up. A port whose speed isn't known counts as 0. */
  const bandwidth = (from: number, to: number) =>
    cables(from, to).reduce(
      (sum, cable) =>
        sum +
        ((cable.local ? speedOf.get(`${from}|${cable.local}`) : undefined) ??
          (cable.remote ? speedOf.get(`${to}|${cable.remote}`) : undefined) ??
          0),
      0,
    );

  /*------ Hops to the Nearest Core ------*/
  const cores = devices.filter((device) => device.kind === "core");
  if (cores.length === 0) blockers.push({ kind: "no_core" });
  const hops = new Map<number, number>(cores.map((core) => [core.id, 0]));
  let frontier = cores.map((core) => core.id);
  for (let distance = 1; frontier.length > 0; distance += 1) {
    const next: number[] = [];
    for (const id of frontier) {
      for (const peerId of adjacent.get(id)?.keys() ?? []) {
        if (hops.has(peerId) || byId.get(peerId)?.kind !== "switch") continue;
        hops.set(peerId, distance);
        next.push(peerId);
      }
    }
    frontier = next;
  }

  /*------ Places ------*/
  const placeOf = new Map<number, TreePlace>();
  const place = (deviceId: number, fields: Partial<TreePlace> = {}) =>
    placeOf.set(deviceId, {
      deviceId,
      parentDeviceId: null,
      hops: null,
      ports: [],
      twoPaths: false,
      noRoute: false,
      ...fields,
    });

  for (const device of devices) {
    if (device.kind === "core") place(device.id, { hops: 0 });
    if (device.kind !== "switch") continue;
    const distance = hops.get(device.id);
    if (distance === undefined) {
      place(device.id, { noRoute: true });
      blockers.push({ kind: "no_route", deviceId: device.id });
      continue;
    }
    // The tie rule: a pair both sides report, then the faster cables, then the upstream device it has, then the name.
    const [parentId, ...others] = [...(adjacent.get(device.id)?.keys() ?? [])]
      .filter((peerId) => hops.get(peerId) === distance - 1)
      .toSorted((one, other) => {
        const order =
          Number(mutual(device.id, other)) - Number(mutual(device.id, one)) ||
          bandwidth(device.id, other) - bandwidth(device.id, one) ||
          Number(other === device.parentDeviceId) - Number(one === device.parentDeviceId);
        return order || byId.get(one)!.name.localeCompare(byId.get(other)!.name);
      });
    place(device.id, {
      parentDeviceId: parentId,
      hops: distance,
      ports: cables(device.id, parentId),
      twoPaths: others.length > 0,
    });
  }

  /*------ Access Points ------*/
  const linkedTo = (deviceId: number) =>
    links.flatMap((link): Array<{ peerId: number; ports: TreePorts }> => {
      if (link.bDeviceId === null) return [];
      if (link.aDeviceId === deviceId) {
        return [{ peerId: link.bDeviceId, ports: { local: link.aPort, remote: link.bPort } }];
      }
      if (link.bDeviceId === deviceId) {
        return [{ peerId: link.aDeviceId, ports: { local: link.bPort, remote: link.aPort } }];
      }
      return [];
    });
  const nearer = (one: number, other: number) =>
    (hops.get(one) ?? Number.POSITIVE_INFINITY) - (hops.get(other) ?? Number.POSITIVE_INFINITY) ||
    byId.get(one)!.name.localeCompare(byId.get(other)!.name);

  for (const device of devices) {
    if (device.kind !== "ap") continue;
    const seen = (apSeenBy.get(device.id) ?? []).toSorted((one, other) => nearer(one.switchId, other.switchId));
    const cabled = linkedTo(device.id)
      .filter(({ peerId }) => isSwitchKind(byId.get(peerId)?.kind ?? ""))
      .toSorted((one, other) => nearer(one.peerId, other.peerId));
    const from = seen[0] ? { peerId: seen[0].switchId, ports: seen[0].ports } : cabled[0];
    place(device.id, from ? { parentDeviceId: from.peerId, ports: [from.ports] } : {});
  }

  /*------ Other Devices ------*/
  // Along their links, outward from the switches: one linked to a hub hangs from the hub, the hub from its switch.
  const reached = new Map<number, number>(
    devices.filter((device) => isSwitchKind(device.kind)).map((device) => [device.id, 0]),
  );
  frontier = [...reached.keys()];
  for (let distance = 1; frontier.length > 0; distance += 1) {
    const next: number[] = [];
    for (const id of frontier) {
      for (const { peerId } of linkedTo(id)) {
        if (reached.has(peerId) || byId.get(peerId)?.kind !== "other") continue;
        reached.set(peerId, distance);
        next.push(peerId);
      }
    }
    frontier = next;
  }
  for (const device of devices) {
    if (device.kind !== "other") continue;
    const distance = reached.get(device.id);
    const [from, ...others] =
      distance === undefined
        ? []
        : linkedTo(device.id)
            .filter(({ peerId }) => reached.get(peerId) === distance - 1)
            .toSorted(
              (one, other) =>
                Number(other.peerId === device.parentDeviceId) - Number(one.peerId === device.parentDeviceId) ||
                byId.get(one.peerId)!.name.localeCompare(byId.get(other.peerId)!.name),
            );
    const twoPaths = others.some((entry) => entry.peerId !== from.peerId);
    place(device.id, from ? { parentDeviceId: from.peerId, ports: [from.ports], twoPaths } : {});
  }

  /*------ Gate ------*/
  // A kind the tree doesn't know stays where it is.
  const places = devices.map(
    (device) =>
      placeOf.get(device.id) ?? {
        deviceId: device.id,
        parentDeviceId: device.parentDeviceId,
        hops: null,
        ports: [],
        twoPaths: false,
        noRoute: false,
      },
  );
  const changes = places.flatMap((entry): TreeChange[] => {
    const from = byId.get(entry.deviceId)!.parentDeviceId;
    return entry.noRoute || entry.parentDeviceId === from
      ? []
      : [{ deviceId: entry.deviceId, from, to: entry.parentDeviceId }];
  });
  return { places, open: blockers.length === 0, blockers, changes };
}
