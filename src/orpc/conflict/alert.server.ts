import type { Database } from "#/db/client.server";
import type { IpConflictData } from "#/lib/ip-conflict";
import { findConflicts } from "#/orpc/conflict/flips";
import {
  findArpRowsOfIps,
  findChangesOfIps,
  findConflictNotes,
  hasConflictEventSince,
} from "#/orpc/conflict/repository";
import { recordEvents } from "#/orpc/event/record.server";
import { HOST_WINDOW_DAYS } from "#/orpc/host/contract";
import { locateMacs } from "#/orpc/host/locate";

/*===== IP Conflict Alerts =====*/
// A core's ARP read that changed IPs' MACs checks them against the flip-flop rule; an IP found flipping raises an
// `ip_conflict` event (PLAN.md 3.12, item 4), which notifies like any other. Two machines keep fighting over the IP until
// someone acts, so one event per IP per `CONFLICT_ALERT_EVERY_HOURS`, and none for an IP an admin marked as known.

/** Hours between two alerts for the same IP. */
export const CONFLICT_ALERT_EVERY_HOURS = 6;
/** How far back the changes are read: an episode flipping on every read longer than this is long since alerted. */
const LOOKBACK_MS = 24 * 3_600_000;
const DAY_MS = 86_400_000;

/**
 * Raises an `ip_conflict` event for each of `ips` (the IPs this read found on another MAC) that is flip-flopping now,
 * with where each machine is plugged in.
 *
 * @param db The ARP read's transaction: its changes are in it, and the events commit with it.
 * @returns How many events were raised.
 */
export async function raiseConflictEvents({
  db,
  deviceId,
  ips,
  now,
}: {
  db: Database;
  deviceId: number;
  ips: string[];
  now: Date;
}): Promise<number> {
  if (ips.length === 0) return 0;
  const changes = await findChangesOfIps({ db, deviceId, ips, from: new Date(now.getTime() - LOOKBACK_MS) });
  // `since: now` keeps the conflicts whose last flip is this read's.
  const found = findConflicts({ changes, since: now });
  if (found.length === 0) return 0;

  /*------ Not Known, Not Alerted Lately ------*/
  const noted = new Set((await findConflictNotes({ db, ips: found.map((entry) => entry.ip) })).map((row) => row.ip));
  const alertSince = new Date(now.getTime() - CONFLICT_ALERT_EVERY_HOURS * 3_600_000);
  const fresh = [];
  for (const conflict of found) {
    if (noted.has(conflict.ip)) continue;
    if (await hasConflictEventSince({ db, ip: conflict.ip, since: alertSince })) continue;
    fresh.push(conflict);
  }
  if (fresh.length === 0) return 0;

  /*------ Where the Machines Are ------*/
  const macs = [...new Set(fresh.flatMap((conflict) => conflict.macs.map((entry) => entry.mac)))];
  // One after the other: `db` is a transaction, one connection.
  const placesOf = await locateMacs({ db, macs, since: new Date(now.getTime() - HOST_WINDOW_DAYS * DAY_MS), now });
  const arpRows = await findArpRowsOfIps({ db, ips: fresh.map((conflict) => conflict.ip) });

  await recordEvents({
    db,
    events: fresh.map((conflict) => {
      const data: IpConflictData = {
        ip: conflict.ip,
        interface: arpRows.find((row) => row.deviceId === deviceId && row.ip === conflict.ip)?.interface ?? "",
        changes: conflict.changes,
        machines: conflict.macs.map(({ mac }) => {
          const place = placesOf.get(mac)?.[0];
          const where = [place?.buildingName, place?.areaName].filter(Boolean).join(" · ");
          return {
            mac,
            port: place ? `${place.deviceName} · ${place.port}` : null,
            jack: place?.jack ?? null,
            place: where || null,
          };
        }),
      };
      return { type: "ip_conflict" as const, at: now, deviceId, data };
    }),
  });
  return fresh.length;
}
