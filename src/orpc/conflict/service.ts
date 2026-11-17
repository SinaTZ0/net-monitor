import type { Database } from "#/db/client.server";
import { readDuplicateData } from "#/lib/mac-flap";
import { archiveAccount } from "#/orpc/config/service";
import { CONFLICT_ACTIVE_MINUTES, CONFLICT_RETURN_MINUTES, findConflicts } from "#/orpc/conflict/flips";
import type { ConflictList, ConflictWindowDays, IpConflict, TakenAddress } from "#/orpc/conflict/contract";
import {
  deleteConflictNote,
  findArpRowsOfIps,
  findConflictNotes,
  findCoreReads,
  findDeviceNames,
  findRepeatedChanges,
  upsertConflictNote,
} from "#/orpc/conflict/repository";
import { HOST_WINDOW_DAYS } from "#/orpc/host/contract";
import { isReading, locateMacs } from "#/orpc/host/locate";
import { isVirtualMac } from "#/orpc/hub/mac-table";
import { findEventsOfType, findLoopSwitches } from "#/orpc/loop/repository";

/*===== IP Conflicts =====*/

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
/** ARP changes read at most for one window: a conflict flipping on every 5-minute read for a week is about 2000. */
const CHANGE_LIMIT = 20_000;
/** Duplicate-address events read at most. */
const TAKEN_EVENT_LIMIT = 200;

/**
 * The window's IP conflicts from the cores' ARP changes (`findConflicts`), each machine with where it is plugged in;
 * the switches' own addresses other machines took (`ip_duplicate` events), grouped per switch, address and machine;
 * and how fresh the ARP reads are.
 */
export async function listConflicts({
  db,
  days,
  now = new Date(),
}: {
  db: Database;
  days: ConflictWindowDays;
  now?: Date;
}): Promise<ConflictList> {
  const since = new Date(now.getTime() - days * DAY_MS);
  const activeSince = now.getTime() - CONFLICT_ACTIVE_MINUTES * MINUTE_MS;
  const [changes, cores, duplicateRows, switches] = await Promise.all([
    // An episode that flips inside the window may have started up to an hour before it.
    findRepeatedChanges({
      db,
      from: new Date(since.getTime() - CONFLICT_RETURN_MINUTES * MINUTE_MS),
      limit: CHANGE_LIMIT,
    }),
    findCoreReads({ db }),
    findEventsOfType({ db, type: "ip_duplicate", from: since, limit: TAKEN_EVENT_LIMIT }),
    findLoopSwitches(db),
  ]);
  const found = findConflicts({ changes, since });
  const ips = [...new Set(found.map((conflict) => conflict.ip))];

  /*------ Taken Switch Addresses ------*/
  const byId = new Map(switches.map((row) => [row.id, row]));
  const groups = new Map<string, Omit<TakenAddress, "virtual" | "macPlace" | "active">>();
  for (const row of duplicateRows) {
    const data = readDuplicateData(row.data);
    if (!data) continue;
    const key = `${row.deviceId ?? row.sourceIp} ${data.ip} ${data.mac}`;
    const lastAt = data.lastAt ? new Date(data.lastAt) : row.at;
    const group = groups.get(key);
    if (group) {
      group.count += data.count;
      if (row.at < group.firstAt) group.firstAt = row.at;
      if (lastAt > group.lastAt) group.lastAt = lastAt;
      continue;
    }
    const known = row.deviceId === null ? undefined : byId.get(row.deviceId);
    const place = [known?.buildingName, known?.areaName].filter((part): part is string => Boolean(part));
    groups.set(key, {
      deviceId: row.deviceId,
      deviceName: known?.name ?? row.sourceIp ?? "?",
      place: place.length > 0 ? place.join(" · ") : null,
      ip: data.ip,
      interface: data.interface,
      mac: data.mac,
      count: data.count,
      firstAt: row.at,
      lastAt,
    });
  }

  /*------ Where the Machines Are ------*/
  const macs = [
    ...new Set([
      ...found.flatMap((conflict) => conflict.macs.map((entry) => entry.mac)),
      ...[...groups.values()].map((group) => group.mac),
    ]),
  ];
  const [placesOf, arpRows, notes, names] = await Promise.all([
    locateMacs({ db, macs, since: new Date(now.getTime() - HOST_WINDOW_DAYS * DAY_MS), now }),
    findArpRowsOfIps({ db, ips }),
    findConflictNotes({ db, ips }),
    findDeviceNames({ db, ids: [...new Set(found.map((conflict) => conflict.deviceId))] }),
  ]);
  const placeOf = (mac: string) => placesOf.get(mac)?.[0] ?? null;
  const noteOf = new Map(notes.map((row) => [row.ip, { text: row.note, at: row.notedAt }]));
  const coreById = new Map(cores.map((row) => [row.id, row]));

  const conflicts = found
    .map((conflict): IpConflict => {
      const rows = arpRows.filter((row) => row.deviceId === conflict.deviceId && row.ip === conflict.ip);
      return {
        coreId: conflict.deviceId,
        coreName: names.get(conflict.deviceId) ?? `#${conflict.deviceId}`,
        coreReadAt: coreById.get(conflict.deviceId)?.readAt ?? null,
        ip: conflict.ip,
        interface: rows[0]?.interface ?? null,
        vlan: rows[0]?.vlan ?? null,
        active: conflict.lastAt.getTime() >= activeSince,
        changes: conflict.changes,
        firstAt: conflict.firstAt,
        lastAt: conflict.lastAt,
        machines: conflict.macs.map((entry) => ({
          mac: entry.mac,
          virtual: isVirtualMac(entry.mac),
          takes: entry.takes,
          lastHadAt: rows.find((row) => row.mac === entry.mac)?.lastSeenAt ?? null,
          place: placeOf(entry.mac),
        })),
        note: noteOf.get(conflict.ip) ?? null,
      };
    })
    .toSorted((a, b) => Number(b.active) - Number(a.active) || b.lastAt.getTime() - a.lastAt.getTime());

  const taken = [...groups.values()]
    .map((group): TakenAddress => ({
      ...group,
      virtual: isVirtualMac(group.mac),
      macPlace: placeOf(group.mac),
      active: group.lastAt.getTime() >= activeSince,
    }))
    .toSorted((a, b) => Number(b.active) - Number(a.active) || b.lastAt.getTime() - a.lastAt.getTime());

  /*------ ARP Reads ------*/
  const readTimes = cores.flatMap((row) => (row.readAt ? [row.readAt.getTime()] : []));
  const failed = cores.find((row) => row.error !== null);
  return {
    now,
    days,
    accountSet: archiveAccount() !== null,
    arp: {
      cores: cores.length,
      readAt: readTimes.length === 0 ? null : new Date(Math.max(...readTimes)),
      failed: failed?.error ? { name: failed.name, error: failed.error } : null,
      reading: cores.some(isReading),
    },
    conflicts,
    taken,
  };
}

/*===== Notes =====*/

/** Marks an IP's conflict as known with a note, or removes the mark when `note` is empty (trimmed by the contract). */
export async function noteConflict({
  db,
  ip,
  note,
  userId,
}: {
  db: Database;
  ip: string;
  note: string;
  userId: string;
}): Promise<{ note: string | null }> {
  if (note === "") {
    await deleteConflictNote({ db, ip });
    return { note: null };
  }
  await upsertConflictNote({ db, ip, note, userId });
  return { note };
}
