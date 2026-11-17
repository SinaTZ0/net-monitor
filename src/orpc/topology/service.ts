import type { Database } from "#/db/client.server";
import { isUniqueViolation } from "#/db/unique-violation";
import { findAutoLinks } from "#/orpc/topology/auto-link";
import type { AutoLink } from "#/orpc/topology/auto-link";
import { findTopologyDrift } from "#/orpc/topology/drift";
import type { TopologyDrift } from "#/orpc/topology/contract";
import {
  deleteIgnore,
  findCurrentNeighbors,
  findDriftDevices,
  findDriftLinks,
  findIgnored,
  findLastCdpRead,
  insertIgnore,
  insertLink,
  setParentIfEmpty,
  updateLinkPort,
} from "#/orpc/topology/repository";

/*===== Read =====*/
async function currentFindings({ db, now }: { db: Database; now: Date }) {
  const [devices, links, neighbors] = await Promise.all([
    findDriftDevices({ db }),
    findDriftLinks({ db }),
    findCurrentNeighbors({ db, now }),
  ]);
  return findTopologyDrift({ devices, links, neighbors });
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
    } else {
      const { linkKind, ...ends } = change;
      await insertLink({ db, values: { ...ends, kind: linkKind } });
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
 * Adds the links both ends' CDP agree on (`findAutoLinks`), each with its switch's upstream device when it had none.
 * The collector runs it after reading CDP. A link another one beat to its port (an admin accepting it meanwhile) is
 * skipped, not an error.
 *
 * @returns The links it added.
 */
export async function addLinksFromCdp({ db, now = new Date() }: { db: Database; now?: Date }): Promise<AutoLink[]> {
  const [devices, links, neighbors, ignored] = await Promise.all([
    findDriftDevices({ db }),
    findDriftLinks({ db }),
    findCurrentNeighbors({ db, now }),
    findIgnored({ db }),
  ]);
  const ignoredKeys = new Set(ignored.map((row) => row.key));
  const added: AutoLink[] = [];
  for (const entry of findAutoLinks({ devices, links, neighbors, ignoredKeys })) {
    const { linkKind, setParent, ...ends } = entry;
    try {
      await db.transaction(async (tx) => {
        await insertLink({ db: tx, values: { ...ends, kind: linkKind } });
        if (setParent) await setParentIfEmpty({ db: tx, deviceId: ends.aDeviceId, parentDeviceId: ends.bDeviceId });
      });
      added.push(entry);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }
  return added;
}
