import type { Database } from "#/db/client.server";
import { isUniqueViolation } from "#/db/unique-violation";
import { DEVICE_KINDS, knownIcon } from "#/lib/network-constants";
import type { DeviceKind, DeviceState } from "#/lib/network-constants";
import { recordEvents } from "#/orpc/event/record.server";
import { findAutoLinks } from "#/orpc/topology/auto-link";
import type { AutoLink } from "#/orpc/topology/auto-link";
import { findTopologyDrift } from "#/orpc/topology/drift";
import type { NetworkTreeView, TopologyDrift } from "#/orpc/topology/contract";
import {
  deleteIgnore,
  findChannels,
  findCurrentNeighbors,
  findDriftDevices,
  findDriftLinks,
  findIgnored,
  findLastCdpRead,
  findPortSpeeds,
  findTreeDevices,
  insertIgnore,
  insertLink,
  lockNetworkTree,
  moveParent,
  updateLinkEnds,
  updateLinkPort,
} from "#/orpc/topology/repository";
import { buildNetworkTree } from "#/orpc/topology/tree";
import type { TreeChange } from "#/orpc/topology/tree";

/*===== Read =====*/
async function currentFindings({ db, now }: { db: Database; now: Date }) {
  const [devices, links, neighbors, channels] = await Promise.all([
    findDriftDevices({ db }),
    findDriftLinks({ db }),
    findCurrentNeighbors({ db, now }),
    findChannels({ db }),
  ]);
  return findTopologyDrift({ devices, links, neighbors, channels });
}

/** The differences between CDP and the links, without the ignored ones, which are listed apart. */
export async function readTopologyDrift({
  db,
  now = new Date(),
}: {
  db: Database;
  now?: Date;
}): Promise<TopologyDrift> {
  const [findings, ignored, readAt] = await Promise.all([
    currentFindings({ db, now }),
    findIgnored({ db }),
    findLastCdpRead({ db }),
  ]);
  const ignoredKeys = new Set(ignored.map((row) => row.key));
  return { findings: findings.filter((finding) => !ignoredKeys.has(finding.key)), ignored, readAt };
}

/*===== Accept =====*/
type AcceptResult = { kind: "success" } | { kind: "not-found" } | { kind: "conflict" };

/**
 * Applies a difference's change, worked out again from the current state: what the admin saw may have changed since,
 * and the key is all the request carries, so nothing in it is trusted as the change itself.
 */
export async function acceptTopologyChange({ db, key }: { db: Database; key: string }): Promise<AcceptResult> {
  const finding = (await currentFindings({ db, now: new Date() })).find((entry) => entry.key === key);
  const change = finding?.change;
  if (!change) return { kind: "not-found" };
  try {
    if (change.kind === "move_port") {
      await updateLinkPort({ db, linkId: change.linkId, side: change.side, port: change.to });
    } else if (change.kind === "make_bundle" && change.linkId !== null) {
      await updateLinkEnds({
        db,
        linkId: change.linkId,
        aPort: change.aPort,
        bPort: change.bPort,
        members: change.members,
      });
    } else {
      // A new link: one cable (`add_link`), or a port-channel no link joins yet (`make_bundle`).
      await insertLink({
        db,
        values: {
          aDeviceId: change.aDeviceId,
          aPort: change.aPort,
          bDeviceId: change.bDeviceId,
          bPort: change.bPort,
          kind: change.linkKind,
          ...(change.kind === "make_bundle" && { members: change.members }),
        },
      });
    }
  } catch (error) {
    if (isUniqueViolation(error)) return { kind: "conflict" };
    throw error;
  }
  return { kind: "success" };
}

/*===== Ignore =====*/
/** Hides a current difference from the list, for good. Only a difference that exists now can be ignored. */
export async function ignoreTopologyFinding({
  db,
  key,
  summary,
  userId,
}: {
  db: Database;
  key: string;
  summary: string;
  userId: string;
}): Promise<{ kind: "success" } | { kind: "not-found" }> {
  const exists = (await currentFindings({ db, now: new Date() })).some((entry) => entry.key === key);
  if (!exists) return { kind: "not-found" };
  await insertIgnore({ db, key, summary, userId });
  return { kind: "success" };
}

export function restoreTopologyFinding({ db, key }: { db: Database; key: string }): Promise<void> {
  return deleteIgnore({ db, key });
}

/*===== Links From CDP =====*/
/**
 * Adds the links both ends' CDP agree on (`findAutoLinks`). The collector runs it after reading CDP, before the tree. A link another one beat to its port (an admin accepting it meanwhile) is
 * skipped, not an error.
 *
 * @returns The links it added.
 */
export async function addLinksFromCdp({ db, now = new Date() }: { db: Database; now?: Date }): Promise<AutoLink[]> {
  const [devices, links, neighbors, channels, ignored] = await Promise.all([
    findDriftDevices({ db }),
    findDriftLinks({ db }),
    findCurrentNeighbors({ db, now }),
    findChannels({ db }),
    findIgnored({ db }),
  ]);
  const ignoredKeys = new Set(ignored.map((row) => row.key));
  const added: AutoLink[] = [];
  for (const entry of findAutoLinks({ devices, links, neighbors, channels, ignoredKeys })) {
    const { linkKind, ...ends } = entry;
    try {
      await insertLink({ db, values: { ...ends, kind: linkKind } });
      added.push(entry);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }
  return added;
}

/*===== Network Tree =====*/
async function currentTree({ db, now }: { db: Database; now: Date }) {
  // One after another: inside `applyNetworkTree`'s transaction they share one connection.
  const devices = await findTreeDevices({ db });
  const neighbors = await findCurrentNeighbors({ db, now });
  const links = await findDriftLinks({ db });
  const speeds = await findPortSpeeds({ db });
  const ignored = await findIgnored({ db });
  const ignoredKeys = new Set(ignored.map((row) => row.key));
  return { devices, tree: buildNetworkTree({ devices, neighbors, links, speeds, ignoredKeys }) };
}

const knownKind = (kind: string): DeviceKind =>
  DEVICE_KINDS.includes(kind as DeviceKind) ? (kind as DeviceKind) : "other";

/** The tree page: every device beside its upstream device now and the tree's, and what keeps the tree closed. */
export async function readNetworkTree({
  db,
  now = new Date(),
}: {
  db: Database;
  now?: Date;
}): Promise<NetworkTreeView> {
  const [{ devices, tree }, readAt] = await Promise.all([currentTree({ db, now }), findLastCdpRead({ db })]);
  const byId = new Map(devices.map((device) => [device.id, device]));
  const ref = (id: number) => ({ id, name: byId.get(id)?.name ?? "" });
  return {
    open: tree.open,
    readAt,
    blockers: tree.blockers.map((blocker) => {
      if (blocker.kind === "no_core") return blocker;
      if (blocker.kind === "no_route") return { kind: blocker.kind, device: ref(blocker.deviceId) };
      const { deviceId, key: _key, ...rest } = blocker;
      return { ...rest, device: ref(deviceId) };
    }),
    nodes: tree.places.map((place) => {
      const device = byId.get(place.deviceId)!;
      return {
        id: device.id,
        name: device.name,
        kind: knownKind(device.kind),
        icon: knownIcon(device.icon),
        state: (device.state ?? "unknown") as DeviceState,
        buildingName: device.buildingName,
        parentDeviceId: device.parentDeviceId,
        treeParentId: place.parentDeviceId,
        hops: place.hops,
        ports: place.ports,
        twoPaths: place.twoPaths,
        noRoute: place.noRoute,
      };
    }),
  };
}

/**
 * Sets the upstream devices the tree gives, when it is complete (its gate is open), each change recorded as a
 * `device_edited` event by the monitor: shown in the log, never sent. The collector runs it after each CDP read, and an
 * admin's edit after saving, since a new core or address can complete the tree. One at a time: it holds a lock.
 *
 * @returns The upstream devices it changed; none while the gate is closed.
 */
export async function applyNetworkTree({ db, now = new Date() }: { db: Database; now?: Date }): Promise<TreeChange[]> {
  return db.transaction(async (tx) => {
    await lockNetworkTree({ db: tx });
    const { devices, tree } = await currentTree({ db: tx, now });
    if (!tree.open || tree.changes.length === 0) return [];
    const nameOf = (id: number | null) =>
      id === null ? null : (devices.find((device) => device.id === id)?.name ?? null);
    const applied: TreeChange[] = [];
    for (const change of tree.changes) {
      if (await moveParent({ db: tx, deviceId: change.deviceId, from: change.from, to: change.to })) {
        applied.push(change);
      }
    }
    await recordEvents({
      db: tx,
      events: applied.map((change) => ({
        type: "device_edited",
        at: now,
        deviceId: change.deviceId,
        isSystem: true,
        data: {
          changes: [{ field: "parentDeviceId", from: nameOf(change.from), to: nameOf(change.to) }],
          by: "network_tree",
        },
      })),
    });
    return applied;
  });
}
