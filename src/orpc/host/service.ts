import type { Database } from "#/db/client.server";
import { archiveAccount, targetOf } from "#/orpc/config/service";
import { findFetchStatus } from "#/orpc/config/repository";
import { raiseConflictEvents } from "#/orpc/conflict/alert.server";
import { ConfigFetchError, execOnce } from "#/orpc/config/ssh.server";
import { parseArpTable } from "#/orpc/host/arp-table";
import { HOST_PARTIAL_LIMIT, HOST_WINDOW_DAYS } from "#/orpc/host/contract";
import type { HostMatch, HostResult } from "#/orpc/host/contract";
import { parseHostQuery } from "#/orpc/host/host-query";
import { isReading, locateMacs } from "#/orpc/host/locate";
import {
  findArpByIp,
  findArpByMacs,
  findArpCore,
  findArpCoreIds,
  findArpReads,
  findLastMacRead,
  findLatestArp,
  findMacsLike,
  markArpReadsQueued,
  saveArpChanges,
  saveArpEntries,
  saveArpRead,
} from "#/orpc/host/repository";
import { isVirtualMac } from "#/orpc/hub/mac-table";
import { findHubDevice, markMacReadsQueued } from "#/orpc/hub/repository";

/*===== Find a Host =====*/

const DAY_MS = 86_400_000;
/** The most IPs a card lists for one MAC: a PC keeps one, a laptop on DHCP a few. */
const IPS_PER_MAC = 3;

/*===== Reading a Core's ARP Table =====*/

export type ArpReadOutcome =
  | { kind: "read"; entries: number; changes: number }
  | { kind: "failed"; reason: string }
  /** No account, or the core's SSH is off. */
  | { kind: "off" }
  | { kind: "not-found" };

/**
 * Reads one core's `show ip arp` and records it: each (IP, MAC) seen is renewed or started (`arp_entry`), and an IP
 * whose MAC differs from the one it last had on this core is written to `arp_change`. Records the attempt either way.
 *
 * Signs in like the hub finder's read: the monitor's own account, the host key the config archive pinned.
 *
 * @param exec Replaces the SSH command (tests).
 */
export async function readCoreArp({
  db,
  deviceId,
  now = new Date(),
  exec = execOnce,
  account = archiveAccount(),
}: {
  db: Database;
  deviceId: number;
  now?: Date;
  exec?: typeof execOnce;
  account?: ReturnType<typeof archiveAccount>;
}): Promise<ArpReadOutcome> {
  const target = await findArpCore({ db, deviceId });
  if (!target) return { kind: "not-found" };
  if (!account || !target.sshEnabled) return { kind: "off" };

  /*------ The Table ------*/
  const status = await findFetchStatus({ db, deviceId });
  let output: string;
  try {
    ({ output } = await exec({
      target: targetOf(target),
      credentials: account,
      command: "show ip arp",
      hostKey: status?.hostKey ?? null,
    }));
    if (output.includes("% Invalid input")) throw new ConfigFetchError("the core has no `show ip arp`");
  } catch (error) {
    const reason = error instanceof ConfigFetchError ? error.message : "the read failed unexpectedly";
    await saveArpRead({ db, deviceId, at: now, entries: null, error: reason });
    if (!(error instanceof ConfigFetchError)) throw error;
    return { kind: "failed", reason };
  }

  /*------ Entries and Changes ------*/
  const entries = parseArpTable(output);
  return db.transaction(async (tx) => {
    const latest = new Map((await findLatestArp({ db: tx, deviceId })).map((row) => [row.ip, row]));
    const changes = entries.flatMap((entry) => {
      const before = latest.get(entry.ip);
      return before && before.mac !== entry.mac
        ? [{ deviceId, ip: entry.ip, fromMac: before.mac, toMac: entry.mac, fromSeenAt: before.lastSeenAt, at: now }]
        : [];
    });
    await saveArpChanges({ db: tx, changes });
    await saveArpEntries({ db: tx, deviceId, entries, at: now });
    await saveArpRead({ db: tx, deviceId, at: now, entries: entries.length, error: null });
    // An IP flip-flopping between machines alerts (the IP-conflicts tool, PLAN.md 3.12 item 4).
    await raiseConflictEvents({ db: tx, deviceId, ips: changes.map((change) => change.ip), now });
    return { kind: "read" as const, entries: entries.length, changes: changes.length };
  });
}

/** Every core whose ARP table is read (the 5-minute round). */
export const allArpCoreIds = (db: Database) => findArpCoreIds({ db });

/*===== Looking Up =====*/

/**
 * Finds a host by what was typed: a whole MAC, a part of one (up to `HOST_PARTIAL_LIMIT` MACs), or an IP (its MACs
 * from the cores' ARP tables, the latest first). Each match lists where the MAC was seen in the last
 * `HOST_WINDOW_DAYS`, the latest place first; places that turned out to be uplinks are left out, as on the hub finder.
 */
export async function findHost({
  db,
  q,
  now = new Date(),
}: {
  db: Database;
  q: string;
  now?: Date;
}): Promise<HostResult> {
  const since = new Date(now.getTime() - HOST_WINDOW_DAYS * DAY_MS);
  const query = parseHostQuery(q);

  /*------ Which MACs ------*/
  let macs: string[] = [];
  let truncated = false;
  let ipRows: Awaited<ReturnType<typeof findArpByIp>> = [];
  if (query.kind === "mac") macs = [query.mac];
  else if (query.kind === "partial") {
    macs = await findMacsLike({ db, digits: query.digits, since, limit: HOST_PARTIAL_LIMIT + 1 });
    truncated = macs.length > HOST_PARTIAL_LIMIT;
    macs = macs.slice(0, HOST_PARTIAL_LIMIT);
  } else if (query.kind === "ip") {
    ipRows = await findArpByIp({ db, ip: query.ip, since });
    macs = [...new Set(ipRows.map((row) => row.mac))];
  }

  /*------ Where and Which IPs ------*/
  const [placesOf, arpRows, macReadAt, arpReads] = await Promise.all([
    locateMacs({ db, macs, since, now }),
    findArpByMacs({ db, macs, since }),
    findLastMacRead({ db }),
    findArpReads({ db }),
  ]);

  const matches = macs.flatMap((mac): HostMatch[] => {
    const places = placesOf.get(mac) ?? [];
    const arp = arpRows.filter((row) => row.mac === mac);
    const forIp = ipRows.filter((row) => row.mac === mac);
    // A whole MAC typed but never seen anywhere is no match; an IP's MAC is one even off every access port (a server
    // behind a switch the monitor doesn't read, or the core itself).
    if (places.length === 0 && arp.length === 0) return [];
    const ips = new Map<string, Date>();
    for (const row of arp) if (!ips.has(row.ip) && ips.size < IPS_PER_MAC) ips.set(row.ip, row.lastSeenAt);
    return [
      {
        mac,
        virtual: isVirtualMac(mac),
        own: arp.some((row) => row.own),
        ipFirstSeenAt: forIp.length === 0 ? null : new Date(Math.min(...forIp.map((row) => row.firstSeenAt.getTime()))),
        ipLastSeenAt: forIp[0]?.lastSeenAt ?? null,
        ips: [...ips].map(([ip, lastSeenAt]) => ({ ip, lastSeenAt })),
        places,
      },
    ];
  });

  /*------ Status ------*/
  const arpReadTimes = arpReads.flatMap((row) => (row.readAt ? [row.readAt.getTime()] : []));
  return {
    now,
    accountSet: archiveAccount() !== null,
    query,
    matches,
    truncated,
    macReadAt,
    arp: {
      cores: arpReads.length,
      readAt: arpReadTimes.length === 0 ? null : new Date(Math.max(...arpReadTimes)),
      error: arpReads.find((row) => row.error !== null)?.error ?? null,
      reading: arpReads.some(isReading),
    },
  };
}

/*===== Reading Now =====*/

/**
 * What a read now covers, marked as queued; the caller queues the reads. `deviceId`: the switch a card shows (a switch
 * or a core the hub finder reads), `arp`: every core's ARP table.
 */
export async function startHostReads({
  db,
  deviceId,
  arp,
  now = new Date(),
}: {
  db: Database;
  deviceId?: number;
  arp?: boolean;
  now?: Date;
}) {
  const switchIds: number[] = [];
  if (deviceId !== undefined) {
    const target = await findHubDevice({ db, deviceId });
    if (target?.sshEnabled) switchIds.push(deviceId);
  }
  const coreIds = arp ? await findArpCoreIds({ db }) : [];
  await Promise.all([
    markMacReadsQueued({ db, deviceIds: switchIds, at: now }),
    markArpReadsQueued({ db, deviceIds: coreIds, at: now }),
  ]);
  return { switchIds, coreIds };
}
