import { setTimeout as delay } from "node:timers/promises";

import { writeHeartbeat } from "#/collector/heartbeat.server";
import { pingHosts } from "#/collector/ping.server";
import { runPingRound } from "#/collector/reachability.server";
import type { HitCounts, RoundSummary } from "#/collector/reachability.server";
import { db } from "#/db/client.server";
import { env } from "#/env.server";
import { createLogger } from "#/lib/logger.server";

/*===== Collector =====*/
// The long-running process beside the app (PLAN.md 3.1): it pings every device and keeps a heartbeat. Later phases add
// the syslog listener and the SNMP poller here. Run with `pnpm collector` in development; in production it's the
// `collector` service of `compose.prod.yaml`, from the app's image, as `deploy/collector.mjs` (bundled by the
// Dockerfile).

const log = createLogger("collector");

const PING_INTERVAL_MS = 10_000;
const HEARTBEAT_INTERVAL_MS = 10_000;
/** The commit the image was built from (the Dockerfile sets it); empty in development. */
const VERSION = process.env.APP_RELEASE ?? "";

/*===== Loops =====*/
/**
 * Runs `task` every `intervalMs`, measured start to start, until `signal` aborts. A round that takes longer than the
 * interval delays the next one instead of overlapping it. A failed round is logged, and the loop goes on: the database
 * or fping being down for a moment must not stop the collector.
 */
async function every({
  name,
  intervalMs,
  signal,
  task,
}: {
  name: string;
  intervalMs: number;
  signal: AbortSignal;
  task: () => Promise<void>;
}): Promise<void> {
  let failing = false;
  while (!signal.aborted) {
    const started = performance.now();
    try {
      await task();
      if (failing) log.info({ loop: name }, "loop recovered");
      failing = false;
    } catch (error) {
      // Logged as an error once per outage, not every round: the error viewer gets one report, not one per 10 s.
      if (failing) log.debug({ err: error, loop: name }, "loop still failing");
      else log.error({ err: error, loop: name }, "loop failed");
      failing = true;
    }
    const wait = Math.max(0, intervalMs - (performance.now() - started));
    await delay(wait, undefined, { signal }).catch(() => {});
  }
}

/*===== Start =====*/
// In development without the switches, the simulated network answers instead of fping (PLAN.md 6, `src/sim/`). Loaded
// only then; `SIM_NETWORK` is refused in production.
const ping = env.SIM_NETWORK ? (await import("#/sim/ping.server")).createSimulatedPing({ db }) : pingHosts;

const stop = new AbortController();
const hits: HitCounts = new Map();
let lastRound: (RoundSummary & { at: string; ms: number }) | null = null;
let lastCounts = "";

const loops = [
  every({
    name: "ping",
    intervalMs: PING_INTERVAL_MS,
    signal: stop.signal,
    task: async () => {
      const started = performance.now();
      const summary = await runPingRound({ db, hits, ping });
      const ms = Math.round(performance.now() - started);
      // A change of the counts is worth a line; the same counts every 10 s are not.
      const counts = JSON.stringify(summary);
      if (counts !== lastCounts) log.info({ ...summary, ms }, "ping round");
      lastCounts = counts;
      lastRound = { ...summary, at: new Date().toISOString(), ms };
    },
  }),
  every({
    name: "heartbeat",
    intervalMs: HEARTBEAT_INTERVAL_MS,
    signal: stop.signal,
    task: () => writeHeartbeat({ db, version: VERSION, stats: { ping: lastRound } }),
  }),
];

log.info({ version: VERSION || "development", simulated: env.SIM_NETWORK }, "collector started");

/*===== Shutdown =====*/
// Docker sends SIGTERM on stop and deploy; Ctrl+C sends SIGINT. The rounds in progress finish (a ping round takes about
// a second), then the pool closes. A second signal exits at once.
let stopping = false;
async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (stopping) process.exit(1);
  stopping = true;
  log.info({ signal }, "collector stopping");
  stop.abort();
  await Promise.all(loops);
  await db.$client.end();
  log.info("collector stopped");
  process.exit(0);
}
process.on("SIGTERM", (signal) => void shutdown(signal));
process.on("SIGINT", (signal) => void shutdown(signal));
