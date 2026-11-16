import { spawn } from "node:child_process";

/*===== fping =====*/
// One fping process per round pings every device at once (PLAN.md 3.3): `-C 1` sends one echo to each address, `-q`
// prints only the summary, one line per address on stderr, `-t` is how long to wait for the answer.

/** How long one echo may take before it counts as a miss. A LAN answers in a few milliseconds. */
const TIMEOUT_MS = 800;
/** The whole fping run. Far above one echo's timeout: it only guards against a hung process. */
const RUN_TIMEOUT_MS = 15_000;

/** Round-trip time in milliseconds per address, or null for no answer. */
export type PingResults = Map<string, number | null>;

/**
 * Reads fping's `-C 1 -q` summary: `192.168.0.24 : 1.84` for an answer, `192.168.0.25 : -` for none. Other lines
 * (an address fping couldn't use) are skipped, which leaves that address out of the result.
 */
export function parseFpingSummary(output: string): PingResults {
  const results: PingResults = new Map();
  for (const line of output.split("\n")) {
    const match = /^(\S+)\s+:\s+(\S+)\s*$/.exec(line);
    if (!match) continue;
    const [, address, value] = match;
    const rtt = Number(value);
    results.set(address, value === "-" || !Number.isFinite(rtt) ? null : rtt);
  }
  return results;
}

/**
 * Pings every address once, together. An address missing from fping's answer (an invalid one) comes back as a miss.
 *
 * @throws When fping can't run (not installed) or fails as a whole (exit code 3 or 4, or a hang).
 */
export function pingHosts(addresses: string[]): Promise<PingResults> {
  if (addresses.length === 0) return Promise.resolve(new Map());

  return new Promise((resolve, reject) => {
    // Addresses go on stdin, not the command line, so a long list never hits the argument limit.
    const child = spawn("fping", ["-C", "1", "-q", "-t", String(TIMEOUT_MS)], {
      stdio: ["pipe", "ignore", "pipe"],
      timeout: RUN_TIMEOUT_MS,
    });
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code, signal) => {
      // 0: every address answered. 1: some didn't. 2: some couldn't be resolved. Anything else is fping failing.
      if (signal || code === null || code > 2) {
        reject(new Error(`fping failed (${signal ?? `exit ${code}`}): ${stderr.trim().slice(0, 500)}`));
        return;
      }
      const parsed = parseFpingSummary(stderr);
      resolve(new Map(addresses.map((address) => [address, parsed.get(address) ?? null])));
    });
    child.stdin.end(addresses.join("\n"));
  });
}
