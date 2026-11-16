// ssh2 is CommonJS: Node gives an ES module only its default export, not `Client` by name.
import ssh2 from "ssh2";
import type { Algorithms } from "ssh2";

import { looksLikeConfig, normalizeConfig } from "#/orpc/config/config-text";

/*===== Running-Config over SSH =====*/
// Reads a switch's running-config the way PLAN.md 3.5 settles it: one SSH exec per command (IOS closes the session after
// it; an exec channel has no pager, so no `terminal length 0`), as the monitor's own switch account.

/** Why a fetch failed, safe to store and show: no password, nothing the switch said beyond its first line. */
export class ConfigFetchError extends Error {
  override name = "ConfigFetchError";
}

export type SshTarget = { host: string; port: number };
export type SshCredentials = { username: string; password: string };

/** A switch that accepts the connection but doesn't answer within this long is given up on. */
const READY_TIMEOUT_MS = 15_000;
/** The whole command, output included (a config is 10–20 KB). */
const COMMAND_TIMEOUT_MS = 30_000;

/**
 * IOS 15.0 on the 2960s offers only these (checked against s_111 on 2026-11-16). Newer switches offer modern ones too,
 * which ssh2 prefers, so the old ones are appended rather than the only choice.
 */
const ALGORITHMS: Algorithms = {
  kex: { append: ["diffie-hellman-group14-sha1", "diffie-hellman-group1-sha1"], prepend: [], remove: [] },
  serverHostKey: { append: ["ssh-rsa"], prepend: [], remove: [] },
  cipher: { append: ["aes128-cbc", "aes256-cbc", "3des-cbc"], prepend: [], remove: [] },
  hmac: { append: ["hmac-sha1"], prepend: [], remove: [] },
};

/** Runs one exec command and returns what it printed. */
function execOnce({
  target,
  credentials,
  command,
}: {
  target: SshTarget;
  credentials: SshCredentials;
  command: string;
}): Promise<string> {
  return new Promise((resolve, reject) => {
    const client = new ssh2.Client();
    let settled = false;
    const finish = (error: Error | null, output = "") => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      client.end();
      if (error) reject(error);
      else resolve(output);
    };
    const timer = setTimeout(
      () => finish(new ConfigFetchError(`no answer within ${COMMAND_TIMEOUT_MS / 1000} s`)),
      COMMAND_TIMEOUT_MS,
    );

    client.on("ready", () => {
      client.exec(command, (error, stream) => {
        if (error) return finish(new ConfigFetchError(`the switch refused the command: ${error.message}`));
        const chunks: Buffer[] = [];
        stream.on("data", (chunk: Buffer) => chunks.push(chunk));
        stream.stderr.on("data", (chunk: Buffer) => chunks.push(chunk));
        stream.on("close", () => finish(null, Buffer.concat(chunks).toString("utf8")));
      });
    });
    // Closed before the command's output ended: the switch dropped the session (an ACL, a full vty pool, a reload).
    client.on("close", () => finish(new ConfigFetchError("the switch closed the connection")));
    client.on("error", (error: Error & { level?: string }) => {
      // ssh2's messages name the failing step without echoing credentials ("All configured authentication methods
      // failed", "Timed out while waiting for handshake", "connect ECONNREFUSED 192.0.2.1:22").
      const reason =
        error.level === "client-authentication" ? "the switch refused the user or password" : error.message;
      finish(new ConfigFetchError(reason));
    });
    client.connect({
      host: target.host,
      port: target.port,
      username: credentials.username,
      password: credentials.password,
      readyTimeout: READY_TIMEOUT_MS,
      algorithms: ALGORITHMS,
      // The switches' host keys aren't pinned (PLAN.md 8: LAN-only, a read-only account); pinning them is Phase 8 work.
      hostVerifier: () => true,
    });
  });
}

/**
 * The switch's running-config, normalized (`normalizeConfig`). A user below level 15 sees only part of the config
 * from `show running-config`, so when that doesn't look whole, `show running-config view full` is tried (PLAN.md 3.5).
 *
 * @throws {ConfigFetchError} When the switch can't be reached, refuses the login, or returns no whole config.
 */
export async function fetchRunningConfig({
  target,
  credentials,
}: {
  target: SshTarget;
  credentials: SshCredentials;
}): Promise<string> {
  let output = "";
  for (const command of ["show running-config", "show running-config view full"]) {
    output = await execOnce({ target, credentials, command });
    const config = normalizeConfig(output);
    if (looksLikeConfig(config)) return config;
  }
  const said = output.trim().split("\n")[0]?.trim().slice(0, 120) || "nothing";
  throw new ConfigFetchError(`the switch didn't return a whole configuration (it said: ${said})`);
}
