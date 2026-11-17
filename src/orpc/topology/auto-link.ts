import { cdpHostname, shortPortName } from "#/lib/port-names";
import type { DriftDevice, DriftLink, DriftNeighbor } from "#/orpc/topology/drift";

/*===== Links From CDP =====*/
// Pure: the links the collector adds by itself after reading CDP, without an admin accepting them on
// `/settings/topology` (PLAN.md 3.9). Only the safe case: two switches (or a switch and a core) that both see each other
// over CDP, on the same pair of ports, with no link between them yet and neither port taken by another link. And only
// within a building, or up to a core or the switch's upstream device, which may be in another one. Everything else
// stays a finding for an admin: one-sided entries (stale, or a box that doesn't poll), a pair seen on several ports (a
// port-channel, whose `Po` name CDP doesn't give), a port that moved, or a pair whose `missing` finding was ignored.

export type AutoLinkDevice = DriftDevice & { buildingId: number };

export type AutoLink = {
  /** The end away from the core (the topology file's convention: traffic "down" is toward `a`). */
  aDeviceId: number;
  aPort: string;
  bDeviceId: number;
  bPort: string;
  linkKind: "uplink" | "chain";
  /** Set `a`'s upstream device to `b`: it had none, and this link is its way to the core. */
  setParent: boolean;
};

const isSwitch = (device: AutoLinkDevice) => device.kind === "switch" || device.kind === "core";
/** A pair of devices in either order: the drift's `missing:<id>:<id>` key without its prefix. */
const pairKey = (one: number, other: number) => `${Math.min(one, other)}:${Math.max(one, other)}`;

export function findAutoLinks({
  devices,
  links,
  neighbors,
  ignoredKeys,
}: {
  devices: AutoLinkDevice[];
  links: DriftLink[];
  /** The current CDP entries (seen in the last hours). */
  neighbors: DriftNeighbor[];
  /** The drift findings an admin ignored: a `missing:<id>:<id>` among them keeps that pair unlinked. */
  ignoredKeys: ReadonlySet<string>;
}): AutoLink[] {
  const byId = new Map(devices.map((device) => [device.id, device]));
  const byName = new Map(devices.map((device) => [device.name.toLowerCase(), device]));
  const byIp = new Map(devices.map((device) => [device.mgmtIp, device]));

  /*------ What Is Taken ------*/
  const usedPorts = new Set<string>();
  const linked = new Set<string>();
  for (const link of links) {
    for (const port of [link.aPort, ...(link.members?.a ?? [])]) usedPorts.add(`${link.aDeviceId}|${port}`);
    if (link.bDeviceId === null) continue;
    for (const port of [link.bPort, ...(link.members?.b ?? [])]) if (port) usedPorts.add(`${link.bDeviceId}|${port}`);
    linked.add(pairKey(link.aDeviceId, link.bDeviceId));
  }

  /*------ What Each Switch Sees ------*/
  /** Per pair, the port pairs each side reports: `<this port>|<that port>` from the lower id's side and the other's. */
  const seen = new Map<string, { low: Set<string>; high: Set<string> }>();
  for (const entry of neighbors) {
    const device = byId.get(entry.deviceId);
    const peer =
      byName.get(cdpHostname(entry.remoteDeviceId).toLowerCase()) ??
      (entry.remoteIp ? byIp.get(entry.remoteIp) : undefined);
    if (!device || !peer || peer.id === device.id || !entry.remotePort) continue;
    if (!isSwitch(device) || !isSwitch(peer)) continue;
    const key = pairKey(device.id, peer.id);
    const sides = seen.get(key) ?? { low: new Set(), high: new Set() };
    // Both sides written in the same order, low id's port first, so the two sets can be compared.
    const remotePort = shortPortName(entry.remotePort);
    if (device.id < peer.id) sides.low.add(`${entry.localPort}|${remotePort}`);
    else sides.high.add(`${remotePort}|${entry.localPort}`);
    seen.set(key, sides);
  }

  /*------ Distance to a Core ------*/
  // Over the links there are, and the upstream devices: the farther end of a new link is its `a`.
  const adjacent = new Map<number, number[]>();
  const connect = (one: number, other: number) => {
    adjacent.set(one, [...(adjacent.get(one) ?? []), other]);
    adjacent.set(other, [...(adjacent.get(other) ?? []), one]);
  };
  for (const link of links) if (link.bDeviceId !== null) connect(link.aDeviceId, link.bDeviceId);
  for (const device of devices) if (device.parentDeviceId !== null) connect(device.id, device.parentDeviceId);
  const distance = new Map<number, number>();
  let frontier = devices.filter((device) => device.kind === "core").map((device) => device.id);
  for (const id of frontier) distance.set(id, 0);
  for (let hops = 1; frontier.length > 0; hops += 1) {
    frontier = frontier.flatMap((id) => (adjacent.get(id) ?? []).filter((next) => !distance.has(next)));
    for (const id of frontier) distance.set(id, hops);
  }
  const far = (device: AutoLinkDevice) => distance.get(device.id) ?? Number.POSITIVE_INFINITY;

  /** Whether `ancestor` is `device`'s upstream device, or that one's, and so on. */
  const isAbove = (ancestor: number, device: AutoLinkDevice): boolean => {
    const visited = new Set<number>();
    for (let id = device.parentDeviceId; id !== null && !visited.has(id); id = byId.get(id)?.parentDeviceId ?? null) {
      if (id === ancestor) return true;
      visited.add(id);
    }
    return false;
  };

  /*------ Pick ------*/
  const result: AutoLink[] = [];
  for (const [key, sides] of seen) {
    if (linked.has(key) || ignoredKeys.has(`missing:${key}`)) continue;
    const agreed = [...sides.low].filter((pair) => sides.high.has(pair));
    // None: one-sided. Several: a port-channel's members, which need its `Po` name.
    if (agreed.length !== 1 || sides.low.size !== 1 || sides.high.size !== 1) continue;

    const [lowId, highId] = key.split(":").map(Number);
    const [lowPort, highPort] = agreed[0].split("|");
    const low = byId.get(lowId)!;
    const high = byId.get(highId)!;
    if (usedPorts.has(`${low.id}|${lowPort}`) || usedPorts.has(`${high.id}|${highPort}`)) continue;
    if (low.kind === "core" && high.kind === "core") continue;

    const related =
      low.buildingId === high.buildingId ||
      [low, high].some((end) => end.kind === "core") ||
      low.parentDeviceId === high.id ||
      high.parentDeviceId === low.id;
    if (!related) continue;

    /*------ Which End Is `a` ------*/
    const lowIsA =
      high.kind === "core" ||
      low.parentDeviceId === high.id ||
      (low.kind !== "core" &&
        high.parentDeviceId !== low.id &&
        (far(low) > far(high) || (far(low) === far(high) && low.name.localeCompare(high.name) > 0)));
    const [a, aPort, b, bPort] = lowIsA ? [low, lowPort, high, highPort] : [high, highPort, low, lowPort];
    // A port that sees two neighbours (a hub between them) is linked once.
    usedPorts.add(`${low.id}|${lowPort}`).add(`${high.id}|${highPort}`);
    result.push({
      aDeviceId: a.id,
      aPort,
      bDeviceId: b.id,
      bPort,
      linkKind: b.kind === "core" ? "uplink" : "chain",
      setParent: a.parentDeviceId === null && !isAbove(a.id, b),
    });
  }
  return result;
}
