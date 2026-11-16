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
      linkKind: "uplink" | "chain" | "ap";
    };

export type DriftFinding = {
  /** Stable while the difference is the same: what an ignore is stored under. */
  key: string;
  kind: "port" | "missing_link" | "unknown" | "silent";
  /** The switch whose CDP reports it (for `silent`, the link's `a` end). */
  device: Ref;
  localPort: string | null;
  neighbor: { name: string; ip: string | null; port: string | null; platform: string | null } | null;
  /** The known device at the other end, when there is one. */
  peer: Ref | null;
  linkId: number | null;
  /** Null when there is nothing to accept, only to ignore. */
  change: DriftChange | null;
};

const isSwitch = (device: DriftDevice) => device.kind === "switch" || device.kind === "core";

/** Every difference between CDP and the links. `neighbors` should be the current ones (seen in the last hours). */
export function findTopologyDrift({
  devices,
  links,
  neighbors,
}: {
  devices: DriftDevice[];
  links: DriftLink[];
  neighbors: DriftNeighbor[];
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

  const findings = new Map<string, DriftFinding>();
  const add = (finding: DriftFinding) => {
    if (!findings.has(finding.key)) findings.set(finding.key, finding);
  };
  /** Links some CDP entry confirmed, so they aren't `silent`. */
  const confirmed = new Set<number>();
  /** Devices whose CDP was read: only their links can be called silent. */
  const reporting = new Set(neighbors.map((neighbor) => neighbor.deviceId));

  for (const entry of neighbors) {
    const device = byId.get(entry.deviceId);
    if (!device) continue;
    const hostname = cdpHostname(entry.remoteDeviceId);
    const peer = byName.get(hostname.toLowerCase()) ?? (entry.remoteIp ? byIp.get(entry.remoteIp) : undefined);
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
        change: null,
      });
      continue;
    }

    /*------ Known, but No Link ------*/
    const between = linksBetween(device.id, peer.id);
    if (between.length === 0) {
      // The end away from the core is `a` (the topology file's convention).
      const deviceIsChild = device.parentDeviceId === peer.id || peer.parentDeviceId !== device.id;
      const [a, aPort, b, bPort] = deviceIsChild
        ? [device, entry.localPort, peer, remotePort]
        : [peer, remotePort, device, entry.localPort];
      const linkKind = [a, b].some((end) => end.kind === "ap")
        ? "ap"
        : [a, b].some((end) => end.kind === "core")
          ? "uplink"
          : "chain";
      add({
        ...base,
        key: `missing:${Math.min(device.id, peer.id)}:${Math.max(device.id, peer.id)}`,
        kind: "missing_link",
        peer: ref(peer),
        linkId: null,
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
      change: null,
    });
  }

  return [...findings.values()];
}
