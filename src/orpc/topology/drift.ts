import type { LinkKind } from "#/lib/network-constants";
import { cdpHostname, shortPortName } from "#/lib/port-names";

/*===== Topology Drift =====*/
// Pure: where what the switches say over CDP differs from the links in the database (PLAN.md 3.9). Nothing changes on
// the map until an admin accepts a difference (`acceptTopologyChange`) or ignores it. Four kinds:
// - `port`: both sides agree two devices are connected, but on another port than the link says (re-cabled, or a
//   mistake copied from the diagram). Accepting moves the link's port.
// - `missing_link`: a switch sees a known device that no link joins it to. Accepting adds the link.
// - `unknown`: a switch sees a neighbour that isn't in the database (a forgotten switch, an IP phone). Ignore it, or add
//   the device by hand first.
// - `silent`: a link between two polled switches that neither one's CDP confirms (unplugged, or CDP off on the port).
// - `bundle`: two devices joined by several cables that SNMP says are a port-channel's members, which the links don't
//   hold as one bundle. Judged per pair, never per cable: one link with one cable's ports can't match two cables, and
//   moving its ports cable by cable only swaps which one disagrees. Accepting makes (or turns the link into) the
//   bundle, named by its two Port-channels.

export type DriftDevice = {
  id: number;
  name: string;
  mgmtIp: string;
  kind: string;
  snmpEnabled: boolean;
  parentDeviceId: number | null;
};

export type DriftLink = {
  id: number;
  aDeviceId: number;
  aPort: string;
  bDeviceId: number | null;
  bPort: string | null;
  members: { a: string[]; b: string[] } | null;
};

export type DriftNeighbor = {
  deviceId: number;
  localPort: string;
  remoteDeviceId: string;
  remoteIp: string | null;
  remotePort: string | null;
  remotePlatform: string | null;
};

/** A port in a Port-channel (`interface.channel`): ports in none aren't listed. */
export type DriftChannel = { deviceId: number; port: string; channel: string };

type Ref = { id: number; name: string };

/** What accepting a difference would change. */
export type DriftChange =
  | { kind: "move_port"; linkId: number; side: "a" | "b"; device: Ref; from: string | null; to: string }
  | {
      kind: "add_link";
      aDeviceId: number;
      aPort: string;
      bDeviceId: number;
      bPort: string;
      linkKind: LinkKind;
    }
  | {
      kind: "make_bundle";
      /** The link to turn into the bundle; null to add one. */
      linkId: number | null;
      aDeviceId: number;
      aPort: string;
      bDeviceId: number;
      bPort: string;
      /** In cable order: `a[i]` and `b[i]` are one cable's two ends. */
      members: { a: string[]; b: string[] };
      linkKind: LinkKind;
    };

/** One cable of a port-channel, from the finding's `device` (`local`) to its `peer` (`remote`). */
export type DriftCable = { local: string; remote: string };

export type DriftFinding = {
  /** Stable while the difference is the same: what an ignore is stored under. */
  key: string;
  kind: "port" | "missing_link" | "unknown" | "silent" | "bundle";
  /** The switch whose CDP reports it (for `silent`, the link's `a` end). */
  device: Ref;
  localPort: string | null;
  neighbor: { name: string; ip: string | null; port: string | null; platform: string | null } | null;
  /** The known device at the other end, when there is one. */
  peer: Ref | null;
  linkId: number | null;
  /** For `bundle`: the cables CDP sees between the two, and the links the map has between them now. */
  bundle: { cables: DriftCable[]; links: DriftCable[] } | null;
  /** Null when there is nothing to accept, only to ignore. */
  change: DriftChange | null;
};

const isSwitch = (device: DriftDevice) => device.kind === "switch" || device.kind === "core";

/*===== Port-Channels =====*/

/** `deviceId|port` → the port's Port-channel. */
export function channelLookup(channels: DriftChannel[]): (deviceId: number, port: string) => string | undefined {
  const byPort = new Map(channels.map((row) => [`${row.deviceId}|${row.port}`, row.channel]));
  return (deviceId, port) => byPort.get(`${deviceId}|${port}`);
}

/**
 * The two Port-channels that several cables between two devices make up: every cable's end on each device in the same
 * one. Null when they aren't one bundle as far as SNMP says (a port in none, or in different ones on one side).
 */
export function bundleOf({
  cables,
  oneId,
  otherId,
  channelOf,
}: {
  /** `one` is the port on `oneId`, `other` the one on `otherId`. */
  cables: { one: string; other: string }[];
  oneId: number;
  otherId: number;
  channelOf: (deviceId: number, port: string) => string | undefined;
}): { one: string; other: string } | null {
  const oneChannels = new Set(cables.map((cable) => channelOf(oneId, cable.one)));
  const otherChannels = new Set(cables.map((cable) => channelOf(otherId, cable.other)));
  const [one] = oneChannels;
  const [other] = otherChannels;
  if (oneChannels.size !== 1 || otherChannels.size !== 1 || !one || !other) return null;
  return { one, other };
}

/** Ports in the order switches list them: `Gi0/9` before `Gi0/10`. */
export const comparePorts = (one: string, other: string) => one.localeCompare(other, "en", { numeric: true });

/*===== Drift =====*/

/** Every difference between CDP and the links. `neighbors` should be the current ones (seen in the last hours). */
export function findTopologyDrift({
  devices,
  links,
  neighbors,
  channels,
}: {
  devices: DriftDevice[];
  links: DriftLink[];
  neighbors: DriftNeighbor[];
  channels: DriftChannel[];
}): DriftFinding[] {
  const byId = new Map(devices.map((device) => [device.id, device]));
  const byName = new Map(devices.map((device) => [device.name.toLowerCase(), device]));
  const byIp = new Map(devices.map((device) => [device.mgmtIp, device]));
  const ref = (device: DriftDevice): Ref => ({ id: device.id, name: device.name });

  /** A link's ports on one device's side: its port and, for a bundle, the members. */
  const portsOn = (link: DriftLink, deviceId: number): Set<string> => {
    const side = link.aDeviceId === deviceId ? "a" : "b";
    const port = side === "a" ? link.aPort : link.bPort;
    return new Set([port, ...(link.members?.[side] ?? [])].filter((name): name is string => !!name));
  };
  const linksBetween = (one: number, other: number) =>
    links.filter(
      (link) =>
        (link.aDeviceId === one && link.bDeviceId === other) || (link.aDeviceId === other && link.bDeviceId === one),
    );

  const peerOf = (entry: DriftNeighbor) =>
    byName.get(cdpHostname(entry.remoteDeviceId).toLowerCase()) ??
    (entry.remoteIp ? byIp.get(entry.remoteIp) : undefined);
  /** A new link's `a` end is the one away from the core (the topology file's convention). */
  const firstIsA = (first: DriftDevice, second: DriftDevice) =>
    first.parentDeviceId === second.id || second.parentDeviceId !== first.id;
  // An other device's link is `uplink`, as when it is drawn on the map (`replaceDrawnLink`).
  const linkKindOf = (a: DriftDevice, b: DriftDevice): LinkKind =>
    [a, b].some((end) => end.kind === "core" || end.kind === "other") ? "uplink" : "chain";
  const channelOf = channelLookup(channels);

  const findings = new Map<string, DriftFinding>();
  const add = (finding: DriftFinding) => {
    if (!findings.has(finding.key)) findings.set(finding.key, finding);
  };
  /** Links some CDP entry confirmed, so they aren't `silent`. */
  const confirmed = new Set<number>();
  /** Devices whose CDP was read: only their links can be called silent. */
  const reporting = new Set(neighbors.map((neighbor) => neighbor.deviceId));

  /*------ Port-Channels, Judged per Pair ------*/
  // Every cable each pair of known devices is seen on, from either end's CDP, written lower id's port first.
  type Pair = { low: DriftDevice; high: DriftDevice; cables: Map<string, { low: string; high: string }> };
  const pairs = new Map<string, Pair>();
  for (const entry of neighbors) {
    const device = byId.get(entry.deviceId);
    const peer = peerOf(entry);
    if (!device || !peer || peer.id === device.id || !entry.remotePort) continue;
    const remotePort = shortPortName(entry.remotePort);
    const [low, lowPort, high, highPort] =
      device.id < peer.id ? [device, entry.localPort, peer, remotePort] : [peer, remotePort, device, entry.localPort];
    const pair = pairs.get(`${low.id}:${high.id}`) ?? { low, high, cables: new Map() };
    pair.cables.set(`${lowPort}|${highPort}`, { low: lowPort, high: highPort });
    pairs.set(`${low.id}:${high.id}`, pair);
  }

  /** Pairs settled here, whose CDP entries the cable-by-cable check below leaves alone. */
  const bundledPairs = new Set<string>();
  for (const [pairKey, { low, high, cables: seen }] of pairs) {
    const cables = [...seen.values()];
    // One cable, or several SNMP puts in no channel (a stale CDP entry after a re-cabling, two links that spanning tree
    // keeps apart): those are judged cable by cable.
    if (cables.length < 2 || !cables.some((cable) => channelOf(low.id, cable.low) || channelOf(high.id, cable.high))) {
      continue;
    }
    bundledPairs.add(pairKey);

    const between = linksBetween(low.id, high.id);
    // Whichever links there are carry these cables, on the right ports or not: none of them is silent.
    for (const link of between) confirmed.add(link.id);
    const carried = (cable: { low: string; high: string }) =>
      between.some((link) => portsOn(link, low.id).has(cable.low) && portsOn(link, high.id).has(cable.high));
    if (cables.every(carried)) continue;

    // An existing link keeps its ends; a new one has the end away from the core as `a`.
    const existing = between.length === 1 ? between[0] : null;
    const lowIsA = existing ? existing.aDeviceId === low.id : firstIsA(low, high);
    const [a, b] = lowIsA ? [low, high] : [high, low];
    const oriented = cables
      .map((cable) => (lowIsA ? { local: cable.low, remote: cable.high } : { local: cable.high, remote: cable.low }))
      .toSorted((one, other) => comparePorts(one.local, other.local));
    const channelsOf = bundleOf({
      cables: oriented.map((cable) => ({ one: cable.local, other: cable.remote })),
      oneId: a.id,
      otherId: b.id,
      channelOf,
    });
    add({
      key: `bundle:${pairKey}:${oriented.map((cable) => `${cable.local}|${cable.remote}`).join(",")}`,
      kind: "bundle",
      device: ref(a),
      localPort: channelsOf?.one ?? null,
      neighbor: null,
      peer: ref(b),
      linkId: existing?.id ?? null,
      bundle: {
        cables: oriented,
        links: between.map((link) => {
          const [local, remote] = link.aDeviceId === a.id ? [link.aPort, link.bPort] : [link.bPort, link.aPort];
          return { local: local ?? "?", remote: remote ?? "?" };
        }),
      },
      // Several links between the two: which one would become the bundle is the admin's call, on the map.
      change:
        channelsOf && between.length <= 1
          ? {
              kind: "make_bundle",
              linkId: existing?.id ?? null,
              aDeviceId: a.id,
              aPort: channelsOf.one,
              bDeviceId: b.id,
              bPort: channelsOf.other,
              members: { a: oriented.map((cable) => cable.local), b: oriented.map((cable) => cable.remote) },
              linkKind: linkKindOf(a, b),
            }
          : null,
    });
  }

  /*------ Cable by Cable ------*/
  for (const entry of neighbors) {
    const device = byId.get(entry.deviceId);
    if (!device) continue;
    const hostname = cdpHostname(entry.remoteDeviceId);
    const peer = peerOf(entry);
    if (peer && bundledPairs.has(`${Math.min(device.id, peer.id)}:${Math.max(device.id, peer.id)}`)) continue;
    const remotePort = entry.remotePort ? shortPortName(entry.remotePort) : null;
    const neighbor = {
      name: entry.remoteDeviceId,
      ip: entry.remoteIp,
      port: remotePort,
      platform: entry.remotePlatform,
    };
    const base = { device: ref(device), localPort: entry.localPort, neighbor };

    /*------ Not in the Database ------*/
    if (!peer) {
      add({
        ...base,
        key: `unknown:${device.id}:${entry.localPort}:${hostname}`,
        kind: "unknown",
        peer: null,
        linkId: null,
        bundle: null,
        change: null,
      });
      continue;
    }

    /*------ Known, but No Link ------*/
    const between = linksBetween(device.id, peer.id);
    if (between.length === 0) {
      const [a, aPort, b, bPort] = firstIsA(device, peer)
        ? [device, entry.localPort, peer, remotePort]
        : [peer, remotePort, device, entry.localPort];
      const linkKind = linkKindOf(a, b);
      add({
        ...base,
        key: `missing:${Math.min(device.id, peer.id)}:${Math.max(device.id, peer.id)}`,
        kind: "missing_link",
        peer: ref(peer),
        linkId: null,
        bundle: null,
        change: aPort && bPort ? { kind: "add_link", aDeviceId: a.id, aPort, bDeviceId: b.id, bPort, linkKind } : null,
      });
      continue;
    }

    /*------ Linked: on the Right Ports? ------*/
    const onThisPort = between.find((link) => portsOn(link, device.id).has(entry.localPort));
    if (onThisPort) {
      confirmed.add(onThisPort.id);
      if (remotePort && !portsOn(onThisPort, peer.id).has(remotePort)) {
        moved({ link: onThisPort, owner: peer, to: remotePort });
      }
    } else if (between.length === 1) {
      confirmed.add(between[0].id);
      moved({ link: between[0], owner: device, to: entry.localPort });
    }

    /** The link's port on `owner`'s side should be `to`; a bundle's members can't be moved from here. */
    function moved({ link, owner, to }: { link: DriftLink; owner: DriftDevice; to: string }) {
      const side = link.aDeviceId === owner.id ? "a" : "b";
      const from = side === "a" ? link.aPort : link.bPort;
      add({
        ...base,
        key: `port:${link.id}:${side}:${to}`,
        kind: "port",
        peer: ref(peer!),
        linkId: link.id,
        bundle: null,
        change: link.members ? null : { kind: "move_port", linkId: link.id, side, device: ref(owner), from, to },
      });
    }
  }

  /*------ Links CDP Doesn't Confirm ------*/
  for (const link of links) {
    const a = byId.get(link.aDeviceId);
    const b = link.bDeviceId === null ? undefined : byId.get(link.bDeviceId);
    if (!a || !b || !isSwitch(a) || !isSwitch(b) || confirmed.has(link.id)) continue;
    if (!reporting.has(a.id) || !reporting.has(b.id)) continue;
    add({
      key: `silent:${link.id}`,
      kind: "silent",
      device: ref(a),
      localPort: link.aPort,
      neighbor: null,
      peer: ref(b),
      linkId: link.id,
      bundle: null,
      change: null,
    });
  }

  return [...findings.values()];
}
