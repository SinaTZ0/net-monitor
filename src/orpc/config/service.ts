import { createHash, createHmac } from "node:crypto";

import type { Database } from "#/db/client.server";
import { env } from "#/env.server";
import type { ConfigTrigger } from "#/lib/network-constants";
import { diffConfigs, diffCounts, maskSecrets } from "#/orpc/config/config-text";
import {
  findArchiveDevices,
  findChangeEvents,
  findFetchStatus,
  findFetchTarget,
  findLatestChangeEvent,
  findLatestVersion,
  findPreviousVersion,
  findVersion,
  findVersionAfterEvent,
  findVersionList,
  insertVersion,
  lockDeviceArchive,
  saveFetchFailure,
  saveFetchSuccess,
  trustOfferedHostKey,
} from "#/orpc/config/repository";
import { ConfigFetchError, fetchSwitchConfig, HostKeyMismatchError } from "#/orpc/config/ssh.server";
import type { SshCredentials, SshTarget, SwitchConfig } from "#/orpc/config/ssh.server";
import { recordEvents } from "#/orpc/event/record.server";
import { simSshTarget } from "#/sim/ssh-target";

/*===== Config Archive =====*/
// Fetching, storing and reading the switches' running-configs (PLAN.md 3.5). A fetch stores a version only when the
// normalized text changed. A change no syslog told about (found by the nightly fetch or an admin's button) is recorded
// as a `config_changed` event of its own, marked `unlogged`, so it alerts like any other.
//
// Each fetch also reads the startup-config: a running-config that differs from it holds changes a reload would lose,
// which the nightly fetch reports as `config_unsaved`. And the switch's SSH host key is pinned by the first fetch that
// works (trust on first use): a switch offering another key isn't read, and `ssh_host_key_changed` is recorded once
// per new key, until an admin trusts it.

/** How many versions the device page lists; older ones stay stored. */
export const VERSION_LIST_LIMIT = 200;

/** The account the archive signs in with; null leaves the archive off. */
export function archiveAccount(): SshCredentials | null {
  if (!env.SWITCH_SSH_USER || !env.SWITCH_SSH_PASSWORD) return null;
  return { username: env.SWITCH_SSH_USER, password: env.SWITCH_SSH_PASSWORD };
}

export const archiveConfigured = () => archiveAccount() !== null;

/** Where a device's SSH server is: the simulated one in development without the switches (PLAN.md 6). */
export const targetOf = (entry: { id: number; mgmtIp: string }): SshTarget =>
  env.SIM_NETWORK ? simSshTarget(entry) : { host: entry.mgmtIp, port: 22 };

/** Stands in for a hidden secret: keyed, so a guessed community can't be checked against it. */
const fingerprint = (value: string) =>
  createHmac("sha256", env.BETTER_AUTH_SECRET).update(`config-secret:${value}`).digest("hex").slice(0, 6);

const shown = ({ text, reveal }: { text: string; reveal: boolean }) =>
  reveal ? text : maskSecrets({ text, fingerprint });

/*===== Fetching =====*/
export type FetchOutcome =
  | { kind: "stored"; versionId: number }
  | { kind: "unchanged"; versionId: number }
  | { kind: "failed"; reason: string }
  /** No account, or (unless by hand) the device's SSH is off. */
  | { kind: "off" }
  | { kind: "not-found" };

/**
 * Reads the device's running-config and stores it if it changed. Records the attempt either way (`config_fetch`). Safe
 * to run twice: the second finds the text unchanged.
 *
 * @param fetch Replaces the SSH read (tests).
 * @param account The account to sign in with: the archive's from the environment, or an admin's on the setup page.
 */
export async function fetchAndStoreConfig({
  db,
  deviceId,
  trigger,
  now = () => new Date(),
  fetch = fetchSwitchConfig,
  account = archiveAccount(),
}: {
  db: Database;
  deviceId: number;
  trigger: ConfigTrigger;
  now?: () => Date;
  fetch?: typeof fetchSwitchConfig;
  account?: SshCredentials | null;
}): Promise<FetchOutcome> {
  const target = await findFetchTarget({ db, deviceId });
  if (!target) return { kind: "not-found" };
  // A device whose SSH is off is read only when an admin asks (by hand, or the setup page, which turns it on).
  if (!account || (trigger !== "manual" && trigger !== "setup" && !target.sshEnabled)) return { kind: "off" };

  const status = await findFetchStatus({ db, deviceId });
  let fetched: SwitchConfig;
  try {
    fetched = await fetch({ target: targetOf(target), credentials: account, hostKey: status?.hostKey ?? null });
  } catch (error) {
    const reason = error instanceof ConfigFetchError ? error.message : "the fetch failed unexpectedly";
    if (error instanceof HostKeyMismatchError) {
      await recordHostKeyMismatch({ db, deviceId, at: now(), reason, pinned: status?.hostKey ?? null, error });
      return { kind: "failed", reason };
    }
    await saveFetchFailure({ db, deviceId, at: now(), error: reason });
    if (!(error instanceof ConfigFetchError)) throw error;
    return { kind: "failed", reason };
  }

  const { running: content, startup, hostKey } = fetched;
  const sha256 = createHash("sha256").update(content).digest("hex");
  const unsaved = startup === null ? null : startup !== content;
  return db.transaction(async (tx) => {
    await lockDeviceArchive({ db: tx, deviceId });
    const at = now();
    await saveFetchSuccess({ db: tx, deviceId, at, hostKey, startup, unsaved });
    // A night's reminder per switch whose changes aren't saved; the fetch after a change finds it unsaved as a rule, so
    // that one says nothing.
    if (unsaved && trigger === "scheduled" && startup !== null) {
      const counts = diffCounts({ older: startup, newer: content });
      await recordEvents({
        db: tx,
        events: [{ type: "config_unsaved", at, deviceId, data: { added: counts.added, removed: counts.removed } }],
      });
    }
    const latest = await findLatestVersion({ db: tx, deviceId });
    if (latest?.sha256 === sha256) return { kind: "unchanged", versionId: latest.id };

    /*------ A New Version ------*/
    const counts = latest ? diffCounts({ older: latest.content, newer: content }) : null;
    // The device's first version is its baseline: there is nothing it changed.
    let eventId = latest ? await findLatestChangeEvent({ db: tx, deviceId, since: latest.fetchedAt }) : null;
    // The setup page knows what changed: it made the change, and shows it.
    if (latest && eventId === null && trigger !== "setup") {
      [eventId] = await recordEvents({
        db: tx,
        events: [
          {
            type: "config_changed",
            at,
            deviceId,
            data: { unlogged: true, trigger, added: counts?.added ?? 0, removed: counts?.removed ?? 0 },
          },
        ],
      });
    }
    const versionId = await insertVersion({
      db: tx,
      values: {
        deviceId,
        fetchedAt: at,
        sha256,
        content,
        trigger,
        eventId,
        linesAdded: counts?.added ?? null,
        linesRemoved: counts?.removed ?? null,
      },
    });
    return { kind: "stored", versionId };
  });
}

/** Records the refused key; a key not seen before is also an event, so a nightly retry doesn't alert again. */
async function recordHostKeyMismatch({
  db,
  deviceId,
  at,
  reason,
  pinned,
  error,
}: {
  db: Database;
  deviceId: number;
  at: Date;
  reason: string;
  pinned: string | null;
  error: HostKeyMismatchError;
}): Promise<void> {
  await db.transaction(async (tx) => {
    await lockDeviceArchive({ db: tx, deviceId });
    const status = await findFetchStatus({ db: tx, deviceId });
    const isNew = status?.offeredHostKey !== error.offered;
    await saveFetchFailure({ db: tx, deviceId, at, error: reason, offeredHostKey: error.offered });
    if (isNew) {
      await recordEvents({
        db: tx,
        events: [{ type: "ssh_host_key_changed", at, deviceId, data: { pinned, offered: error.offered } }],
      });
    }
  });
}

/**
 * Pins the key the device's switch offered in place of the pinned one; the next fetch reads it again.
 *
 * @returns Whether there was such a key.
 */
export async function trustHostKey({ db, deviceId }: { db: Database; deviceId: number }): Promise<boolean> {
  return trustOfferedHostKey({ db, deviceId });
}

/*===== Reading =====*/
export async function listArchiveDevices({ db }: { db: Database }) {
  const devices = await findArchiveDevices({ db });
  return { configured: archiveConfigured(), devices };
}

type ChangeRow = Awaited<ReturnType<typeof findChangeEvents>>[number];

function toChange(row: ChangeRow) {
  const commands = Array.isArray(row.data.commands)
    ? row.data.commands.filter((command): command is string => typeof command === "string")
    : [];
  return {
    eventId: row.id,
    at: row.at,
    actorUser: row.actorUser,
    actorIp: row.actorIp,
    commands,
    unlogged: row.data.unlogged === true,
  };
}

/**
 * The device's versions, newest first, each with the recorded changes it holds (those after the version before it),
 * and the changes newer than every version (fetched within a couple of minutes). With `eventId`, also the version that
 * holds that change, for the notification's link.
 */
export async function readConfigOverview({
  db,
  deviceId,
  eventId,
}: {
  db: Database;
  deviceId: number;
  eventId?: number;
}) {
  const target = await findFetchTarget({ db, deviceId });
  if (!target) return null;
  const versions = await findVersionList({ db, deviceId, limit: VERSION_LIST_LIMIT });
  const truncated = versions.length === VERSION_LIST_LIMIT;
  const changes = (
    await findChangeEvents({
      db,
      deviceId,
      from: truncated ? (versions.at(-1)?.fetchedAt ?? null) : null,
      to: new Date(),
    })
  ).map(toChange);

  /*------ Each Change to the Version That Holds It ------*/
  // Oldest first: a change belongs to the first version fetched at or after it. A device's first version is the
  // archive's starting point, so the changes before it (made before the archive read the switch) belong to none, and
  // with no version yet nothing is waiting either.
  const ascending = versions.toReversed();
  const held = new Map<number, ReturnType<typeof toChange>[]>(versions.map((version) => [version.id, []]));
  const pending: ReturnType<typeof toChange>[] = [];
  for (const change of changes) {
    const version = ascending.find((entry) => entry.fetchedAt.getTime() >= change.at.getTime());
    if (!version) {
      if (versions.length > 0) pending.push(change);
    } else if (version.linesAdded !== null) {
      held.get(version.id)?.push(change);
    }
  }

  const status = await findFetchStatus({ db, deviceId });
  // What a reload would lose: the latest version (the running-config the startup-config was read with) against it.
  const latest = status?.unsaved && status.startup !== null ? await findLatestVersion({ db, deviceId }) : undefined;
  const unsaved = latest && status?.startup ? diffCounts({ older: status.startup, newer: latest.content }) : null;
  return {
    device: { id: target.id, name: target.name, mgmtIp: target.mgmtIp, sshEnabled: target.sshEnabled },
    configured: archiveConfigured(),
    status: status
      ? {
          attemptedAt: status.attemptedAt,
          succeededAt: status.succeededAt,
          error: status.error,
          hostKey: status.hostKey,
          offeredHostKey: status.offeredHostKey,
          unsaved: unsaved && latest ? { ...unsaved, versionId: latest.id } : null,
        }
      : null,
    versions: versions.map((version) => ({
      ...version,
      trigger: version.trigger as ConfigTrigger,
      changes: held.get(version.id) ?? [],
    })),
    pending,
    eventVersionId: eventId ? await findVersionAfterEvent({ db, deviceId, eventId }) : null,
  };
}

/**
 * Two versions of one device compared, secrets hidden unless `reveal`. Without `fromId`, the version before `toId`;
 * with none before it, `toId`'s whole text as unchanged lines. `"startup"`: the startup-config the last fetch read.
 * `full` keeps every unchanged line.
 */
export async function readConfigDiff({
  db,
  deviceId,
  toId,
  fromId,
  reveal,
  full,
}: {
  db: Database;
  deviceId: number;
  toId: number;
  fromId?: number | "startup";
  reveal: boolean;
  full: boolean;
}) {
  const to = await findVersion({ db, versionId: toId });
  if (!to || to.deviceId !== deviceId) return null;

  if (fromId === "startup") {
    const status = await findFetchStatus({ db, deviceId });
    if (!status?.startup || !status.succeededAt) return null;
    const diff = diffConfigs({
      older: shown({ text: status.startup, reveal }),
      newer: shown({ text: to.content, reveal }),
      context: full ? Infinity : undefined,
    });
    return {
      from: { kind: "startup" as const, fetchedAt: status.succeededAt },
      to: { id: to.id, fetchedAt: to.fetchedAt },
      ...diff,
    };
  }

  const previousId = fromId ?? (await findPreviousVersion({ db, deviceId, before: to }));
  const from = previousId === null ? null : await findVersion({ db, versionId: previousId });
  if (from === undefined || (from && from.deviceId !== deviceId)) return null;

  const newer = shown({ text: to.content, reveal });
  const older = from ? shown({ text: from.content, reveal }) : newer;
  const diff = diffConfigs({ older, newer, context: full || !from ? Infinity : undefined });
  return {
    from: from ? { kind: "version" as const, id: from.id, fetchedAt: from.fetchedAt } : null,
    to: { id: to.id, fetchedAt: to.fetchedAt },
    ...diff,
  };
}

/** One version's text, for the download: secrets hidden unless `reveal`. */
export async function readConfigText({ db, versionId, reveal }: { db: Database; versionId: number; reveal: boolean }) {
  const version = await findVersion({ db, versionId });
  if (!version) return null;
  return {
    deviceName: version.deviceName,
    fetchedAt: version.fetchedAt,
    content: `${shown({ text: version.content, reveal })}\n`,
  };
}
