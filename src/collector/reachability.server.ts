import { eq, sql } from "drizzle-orm";

import { blocksChildren, nextDeviceState, parentsFirst } from "#/collector/device-state";
import type { DeviceCounters } from "#/collector/device-state";
import { pingHosts } from "#/collector/ping.server";
import type { PingResults } from "#/collector/ping.server";
import { device, deviceStatus } from "#/db/schema";
import type { Database } from "#/db/client.server";
import { DEVICE_STATES } from "#/lib/network-constants";
import type { DeviceState, EventType } from "#/lib/network-constants";
import { recordEvents } from "#/orpc/event/record.server";

/*===== Reachability =====*/
// One ping round over every device (PLAN.md 3.3): ping them all with one fping, run each through the state machine,
// parents first, and write the result in one transaction: every device's `device_status` row, and an event for each
// change of state.

/** What one round saw, for the log and the heartbeat. */
export type RoundSummary = { devices: number } & Record<DeviceState, number>;

/** Answers in a row per device. Kept by the caller between rounds; the rest of the counters live in the database. */
export type HitCounts = Map<number, number>;

function asState(value: string | null): DeviceState {
  return DEVICE_STATES.includes(value as DeviceState) ? (value as DeviceState) : "unknown";
}

/**
 * Pings every device once and records the outcome.
 *
 * @param hits Answers in a row per device, carried from the previous round; updated in place.
 * @param ping Replaces fping, for tests.
 */
export async function runPingRound({
  db,
  hits,
  ping = pingHosts,
}: {
  db: Database;
  hits: HitCounts;
  ping?: (addresses: string[]) => Promise<PingResults>;
}): Promise<RoundSummary> {
  /*------ Devices ------*/
  const rows = await db
    .select({
      id: device.id,
      address: device.mgmtIp,
      parentId: device.parentDeviceId,
      state: deviceStatus.state,
      misses: deviceStatus.consecutiveFail,
    })
    .from(device)
    .leftJoin(deviceStatus, eq(deviceStatus.deviceId, device.id));

  const summary: RoundSummary = { devices: rows.length, unknown: 0, up: 0, down: 0, unreachable: 0, degraded: 0 };
  // A deleted device's count would otherwise stay forever.
  const present = new Set(rows.map((row) => row.id));
  for (const id of hits.keys()) if (!present.has(id)) hits.delete(id);
  if (rows.length === 0) return summary;

  /*------ Ping ------*/
  const results = await ping([...new Set(rows.map((row) => row.address))]);
  const now = new Date();

  /*------ States, Parents First ------*/
  const byId = new Map(rows.map((row) => [row.id, row]));
  const decided = new Map<number, DeviceCounters>();
  const changes: { deviceId: number; type: EventType; from: DeviceState; to: DeviceState }[] = [];

  for (const id of parentsFirst(rows)) {
    const row = byId.get(id)!;
    const current: DeviceCounters = { state: asState(row.state), misses: row.misses ?? 0, hits: hits.get(id) ?? 0 };
    const parent = row.parentId === null ? undefined : decided.get(row.parentId);
    const { next, event: type } = nextDeviceState({
      current,
      answered: results.get(row.address) != null,
      parentBlocked: parent !== undefined && blocksChildren(parent.state),
    });
    decided.set(id, next);
    hits.set(id, next.hits);
    summary[next.state] += 1;
    if (type) changes.push({ deviceId: id, type, from: current.state, to: next.state });
  }

  /*------ Write ------*/
  // In device_id order: the SNMP poll locks these rows in that order too, so the two wait for each other instead of
  // deadlocking (`pollRound` in snmp-poller.server.ts). An upsert takes its rows in the order of its VALUES.
  const statuses = rows
    .toSorted((a, b) => a.id - b.id)
    .map((row) => {
      const next = decided.get(row.id)!;
      return {
        deviceId: row.id,
        state: next.state,
        since: now,
        lastPingAt: now,
        rttMs: results.get(row.address) ?? null,
        consecutiveFail: next.misses,
      };
    });

  await db.transaction(async (tx) => {
    await tx
      .insert(deviceStatus)
      .values(statuses)
      .onConflictDoUpdate({
        target: deviceStatus.deviceId,
        set: {
          // `since` is when the current state began: it moves only when the state does.
          since: sql`case when ${deviceStatus.state} is distinct from excluded.state then excluded.since else ${deviceStatus.since} end`,
          state: sql`excluded.state`,
          lastPingAt: sql`excluded.last_ping_at`,
          rttMs: sql`excluded.rtt_ms`,
          consecutiveFail: sql`excluded.consecutive_fail`,
        },
      });
    if (changes.length > 0) {
      // Each change queues its notification with it (`recordEvents`).
      await recordEvents({
        db: tx,
        events: changes.map((change) => ({
          at: now,
          deviceId: change.deviceId,
          type: change.type,
          data: { from: change.from, to: change.to },
        })),
      });
    }
  });

  return summary;
}
