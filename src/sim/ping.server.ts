import { randomInt } from "node:crypto";

import type { PingResults } from "#/collector/ping.server";
import type { Database } from "#/db/client.server";
import { device } from "#/db/schema";
import { createLogger } from "#/lib/logger.server";
import { isApIcon } from "#/lib/network-constants";
import { reachableDevices } from "#/sim/network";
import { readSimState, writeSimOutages } from "#/sim/state.server";

/*===== Simulated Ping =====*/
// Stands in for fping when `SIM_NETWORK` is on (`src/collector.server.ts`): answers for the devices the simulated
// network can reach (`src/sim/network.ts`), with LAN-like round-trip times.

const log = createLogger("sim");

const ROUND_MS = 10_000;
/** About one chaos outage every 3 minutes, at one ping round per 10 s. */
const CHAOS_START_CHANCE = 0.05;
const CHAOS_MIN_ROUNDS = 3;
const CHAOS_MAX_ROUNDS = 30;

/**
 * Returns a `ping` for `runPingRound` that asks the simulated network. It keeps chaos outages between rounds, so make
 * one per collector.
 */
export function createSimulatedPing({ db }: { db: Database }): (addresses: string[]) => Promise<PingResults> {
  /** Device name → rounds left. */
  const outages = new Map<string, number>();

  return async (addresses) => {
    const state = await readSimState();
    const devices = await db
      .select({
        id: device.id,
        name: device.name,
        address: device.mgmtIp,
        kind: device.kind,
        icon: device.icon,
        parentId: device.parentDeviceId,
      })
      .from(device);

    /*------ Chaos ------*/
    for (const [name, left] of outages) {
      if (left > 1 && state.chaos) outages.set(name, left - 1);
      else {
        outages.delete(name);
        log.info({ device: name }, "chaos outage over");
      }
    }
    // The cores stay up: an outage there takes half the map with it, which `pnpm sim off` does on purpose.
    const candidates = devices.filter((entry) => entry.kind !== "core" && !outages.has(entry.name));
    if (state.chaos && candidates.length > 0 && Math.random() < CHAOS_START_CHANCE) {
      const victim = candidates[randomInt(candidates.length)];
      const rounds = randomInt(CHAOS_MIN_ROUNDS, CHAOS_MAX_ROUNDS + 1);
      outages.set(victim.name, rounds);
      log.info({ device: victim.name, seconds: (rounds * ROUND_MS) / 1000 }, "chaos outage");
    }
    await writeSimOutages(
      Object.fromEntries(
        [...outages].map(([name, left]) => [name, new Date(Date.now() + left * ROUND_MS).toISOString()]),
      ),
    );

    /*------ Answers ------*/
    const off = new Set([...state.off, ...outages.keys()]);
    const reachable = reachableDevices({ devices, off });
    const hopsByAddress = new Map(
      devices.flatMap((entry) => {
        const hops = reachable.get(entry.id);
        return hops === undefined ? [] : [[entry.address, { hops, ap: isApIcon(entry.icon) }] as const];
      }),
    );

    const results: PingResults = new Map();
    for (const address of addresses) {
      const answer = hopsByAddress.get(address);
      const lost = Math.random() * 100 < state.lossPercent;
      // A switch answers in under a millisecond per hop; an AP's CPU takes a few.
      const rtt = answer && !lost ? 0.3 + 0.25 * answer.hops + Math.random() * 0.4 + (answer.ap ? 2 : 0) : null;
      results.set(address, rtt === null ? null : Math.round(rtt * 100) / 100);
    }
    return results;
  };
}
