import { setTimeout as delay } from "node:timers/promises";

import { writeHeartbeat } from "#/collector/heartbeat.server";
import { pingHosts } from "#/collector/ping.server";
import { runPingRound } from "#/collector/reachability.server";
import type { HitCounts, RoundSummary } from "#/collector/reachability.server";
import { createSnmpPoller, FAST_POLL_MS, SLOW_POLL_MS } from "#/collector/snmp-poller.server";
import type { PollSummary, SnmpPoller } from "#/collector/snmp-poller.server";
import { startSyslogListener } from "#/collector/syslog.server";
import { db } from "#/db/client.server";
import { addLinksFromCdp, applyNetworkTree } from "#/orpc/topology/service";
import { env } from "#/env.server";
import { createLogger } from "#/lib/logger.server";

/*===== Collector =====*/
// The long-running process beside the app (PLAN.md 3.1): it receives the switches' syslog, pings every device, polls
// their traffic over SNMP and keeps a heartbeat. Run with `pnpm collector` in development; in production it's the
// `collector` service of `compose.prod.yaml`, from the app's image, as `deploy/collector.mjs` (bundled by the
// Dockerfile).

const log = createLogger("collector");

const PING_INTERVAL_MS = 10_000;
const HEARTBEAT_INTERVAL_MS = 10_000;
/**
 * How often the CDP loop looks for switches due a read: each is read hourly (`readCdp`), and a switch just added within
 * this, so its links appear on the map soon after.
 */
const CDP_INTERVAL_MS = 60_000;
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

/*------ SNMP ------*/
// Off without keys: the map then shows reachability only. Simulated switches answer on local ports instead of 161.
const credentials = { user: env.SNMP_USER, authKey: env.SNMP_AUTH_KEY, privKey: env.SNMP_PRIV_KEY };
const snmpOn = credentials.user !== "" && credentials.authKey !== "" && credentials.privKey !== "";
const simulatedSnmp =
  env.SIM_NETWORK && snmpOn
    ? await (await import("#/sim/snmp.server")).startSimulatedSnmp({ db, credentials, log: createLogger("sim") })
    : null;
const targetOf = env.SIM_NETWORK
  ? (await import("#/sim/snmp.server")).simSnmpTarget
  : (entry: { address: string }) => ({ host: entry.address, port: 161 });
const poller: SnmpPoller | null = snmpOn
  ? createSnmpPoller({ db, credentials, targetOf, log: createLogger("snmp") })
  : null;
if (!snmpOn) log.warn("SNMP_AUTH_KEY or SNMP_PRIV_KEY is empty: no traffic polling");

/*------ SSH ------*/
// The simulated switches also answer the config archive's SSH fetch, which the app runs (PLAN.md 6). Off without the
// archive's account, as the archive itself is.
const simulatedSsh =
  env.SIM_NETWORK && env.SWITCH_SSH_USER && env.SWITCH_SSH_PASSWORD
    ? await (
        await import("#/sim/ssh.server")
      ).startSimulatedSsh({
        db,
        credentials: { username: env.SWITCH_SSH_USER, password: env.SWITCH_SSH_PASSWORD },
        log: createLogger("sim"),
      })
    : null;

/*------ Syslog ------*/
// A relay in development stands for the switch behind it (PLAN.md 6); `env` refuses the map in production.
const sourceMap = new Map(
  env.SYSLOG_DEV_SOURCE_MAP.split(",")
    .filter(Boolean)
    .map((pair) => pair.split("=") as [string, string]),
);
const syslog = await startSyslogListener({
  db,
  port: env.SYSLOG_PORT,
  log: createLogger("syslog"),
  systemUser: env.SWITCH_SSH_USER,
  sourceMap,
  acceptEnvelope: env.SIM_NETWORK,
});

const stop = new AbortController();
const hits: HitCounts = new Map();
let lastRound: (RoundSummary & { at: string; ms: number }) | null = null;
let lastCounts = "";
const snmpStats: Record<string, (PollSummary & { at: string; ms: number }) | null> = {
  fast: null,
  slow: null,
  cdp: null,
};

/**
 * A loop's task that runs one SNMP round and keeps its summary for the heartbeat. `after` runs once a round read
 * something. A CDP round with no switch due (most of them) leaves the last summary standing.
 */
function snmpRound(
  name: "fast" | "slow" | "cdp",
  round: (poller: SnmpPoller) => Promise<PollSummary>,
  after?: () => Promise<void>,
) {
  return async () => {
    if (!poller) return;
    const started = performance.now();
    const summary = await round(poller);
    if (name === "cdp" && summary.devices === 0) return;
    if (summary.answered > 0) await after?.();
    const ms = Math.round(performance.now() - started);
    const previous = snmpStats[name];
    // A switch that stopped or started answering is worth a line; the same counts every 30 s are not.
    if (previous?.failed !== summary.failed || previous.answered !== summary.answered) {
      log.info({ round: name, ...summary, ms }, "snmp round");
    }
    snmpStats[name] = { ...summary, at: new Date().toISOString(), ms };
  };
}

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
    name: "snmp-fast",
    intervalMs: FAST_POLL_MS,
    signal: stop.signal,
    task: snmpRound("fast", (p) => p.pollFast()),
  }),
  every({
    name: "snmp-slow",
    intervalMs: SLOW_POLL_MS,
    signal: stop.signal,
    task: snmpRound("slow", (p) => p.pollSlow()),
  }),
  every({
    name: "cdp",
    intervalMs: CDP_INTERVAL_MS,
    signal: stop.signal,
    task: snmpRound(
      "cdp",
      (p) => p.readCdp(),
      async () => {
        const added = await addLinksFromCdp({ db });
        if (added.length > 0) log.info({ links: added }, "links added from cdp");
        // After the links: the tree reads the same CDP, and sets the upstream devices once it is complete.
        const moved = await applyNetworkTree({ db });
        if (moved.length > 0) log.info({ changes: moved }, "upstream devices set from the network tree");
      },
    ),
  }),
  every({
    name: "heartbeat",
    intervalMs: HEARTBEAT_INTERVAL_MS,
    signal: stop.signal,
    task: () =>
      writeHeartbeat({ db, version: VERSION, stats: { ping: lastRound, snmp: snmpStats, syslog: syslog.stats() } }),
  }),
];

log.info(
  { version: VERSION || "development", simulated: env.SIM_NETWORK, snmp: snmpOn, syslogPort: env.SYSLOG_PORT },
  "collector started",
);

/*===== Shutdown =====*/
// Docker sends SIGTERM on stop and deploy; Ctrl+C sends SIGINT. The rounds in progress finish (a ping round takes about
// a second, an SNMP round a few with switches timing out), the syslog socket closes after storing what it received,
// then the sessions and the pool close. A second signal exits
// at once.
let stopping = false;
async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (stopping) process.exit(1);
  stopping = true;
  log.info({ signal }, "collector stopping");
  stop.abort();
  await Promise.all(loops);
  // Waits for the messages already received to be stored.
  await syslog.stop();
  poller?.close();
  simulatedSnmp?.stop();
  simulatedSsh?.stop();
  await db.$client.end();
  log.info("collector stopped");
  process.exit(0);
}
process.on("SIGTERM", (signal) => void shutdown(signal));
process.on("SIGINT", (signal) => void shutdown(signal));
