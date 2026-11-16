import type { Database } from "#/db/client.server";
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

/** Postgres's unique violation: another link already has that end. */
const isUniqueViolation = (error: unknown) =>
  typeof error === "object" && error !== null && "cause" in error
    ? (error.cause as { code?: string } | undefined)?.code === "23505"
    : (error as { code?: string } | null)?.code === "23505";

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
