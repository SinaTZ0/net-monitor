import { createHash } from "node:crypto";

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

/** The switch offered another host key than the one pinned: maybe a replaced switch, maybe something in between. */
export class HostKeyMismatchError extends ConfigFetchError {
  override name = "HostKeyMismatchError";
  constructor(readonly offered: string) {
    super("the switch offered a different SSH host key");
  }
}

/** A host key as `ssh-keygen -l` and OpenSSH's warnings print it: `SHA256:` and the unpadded base64 of its hash. */
export const hostKeyFingerprint = (key: Buffer) =>
  `SHA256:${createHash("sha256").update(key).digest("base64").replace(/=+$/, "")}`;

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

/**
 * Runs one exec command and returns what it printed, with the key the switch offered. With `hostKey`, a switch that
 * offers another key is refused before the password is sent.
 */
function execOnce({
  target,
  credentials,
  command,
  hostKey,
}: {
  target: SshTarget;
  credentials: SshCredentials;
  command: string;
  hostKey: string | null;
}): Promise<{ output: string; hostKey: string }> {
  return new Promise((resolve, reject) => {
    const client = new ssh2.Client();
    let settled = false;
    let offered = "";
    const finish = (error: Error | null, output = "") => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      client.end();
      if (error) reject(error);
      else resolve({ output, hostKey: offered });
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
    // Refusing the key ends the connection with an error, a close, or both, in an order that isn't promised.
    const refusedKey = () => hostKey !== null && offered !== "" && offered !== hostKey;
    client.on("close", () =>
      finish(
        refusedKey() ? new HostKeyMismatchError(offered) : new ConfigFetchError("the switch closed the connection"),
      ),
    );
    client.on("error", (error: Error & { level?: string }) => {
      if (refusedKey()) return finish(new HostKeyMismatchError(offered));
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
      // The raw key (no `hostHash`). Without a pinned key yet, any is taken: trust on first use.
      hostVerifier: (key: Buffer) => {
        offered = hostKeyFingerprint(key);
        return hostKey === null || offered === hostKey;
      },
    });
  });
}

export type SwitchConfig = {
  running: string;
  /** Null when the account may not read it (below level 15) or the read failed: whether it's saved is then unknown. */
  startup: string | null;
  /** The key the switch offered, for the caller to pin. */
  hostKey: string;
};

/**
 * The switch's running-config and startup-config, normalized (`normalizeConfig`). A user below level 15 sees only part
 * of the config from `show running-config`, so when that doesn't look whole, `show running-config view full` is tried
 * (PLAN.md 3.5). IOS ends the session after each exec, so each command signs in again.
 *
 * @param hostKey The pinned key (`hostKeyFingerprint`), or null to take the one offered.
 * @throws {HostKeyMismatchError} When the switch offers another key than `hostKey`.
 * @throws {ConfigFetchError} When the switch can't be reached, refuses the login, or returns no whole running-config.
 */
export async function fetchSwitchConfig({
  target,
  credentials,
  hostKey,
}: {
  target: SshTarget;
  credentials: SshCredentials;
  hostKey: string | null;
}): Promise<SwitchConfig> {
  let output = "";
  let running: string | null = null;
  let offered = hostKey;
  for (const command of ["show running-config", "show running-config view full"]) {
    const result = await execOnce({ target, credentials, command, hostKey: offered });
    output = result.output;
    offered = result.hostKey;
    const config = normalizeConfig(output);
    if (looksLikeConfig(config)) {
      running = config;
      break;
    }
  }
  if (running === null || offered === null) {
    const said = output.trim().split("\n")[0]?.trim().slice(0, 120) || "nothing";
    throw new ConfigFetchError(`the switch didn't return a whole configuration (it said: ${said})`);
  }

  /*------ Startup-Config ------*/
  // Only compared with the running-config (unsaved changes), so a failure here leaves that unknown instead of failing
  // the fetch.
  let startup: string | null = null;
  try {
    const result = await execOnce({ target, credentials, command: "show startup-config", hostKey: offered });
    const config = normalizeConfig(result.output);
    startup = looksLikeConfig(config) ? config : null;
  } catch (error) {
    if (!(error instanceof ConfigFetchError)) throw error;
  }
  return { running, startup, hostKey: offered };
}
