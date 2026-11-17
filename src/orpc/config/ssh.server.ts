import { createHash } from "node:crypto";

// ssh2 is CommonJS: Node gives an ES module only its default export, not `Client` by name.
import ssh2 from "ssh2";
import type { Algorithms, Client, ClientChannel } from "ssh2";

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
 * Signs in to the switch. With `hostKey`, a switch that offers another key is refused before the password is sent.
 * Resolves with the open connection and the key it offered; the caller ends the connection.
 *
 * @throws {HostKeyMismatchError} When the switch offers another key than `hostKey`.
 * @throws {ConfigFetchError} When the switch can't be reached or refuses the login.
 */
function connect({
  target,
  credentials,
  hostKey,
}: {
  target: SshTarget;
  credentials: SshCredentials;
  hostKey: string | null;
}): Promise<{ client: Client; hostKey: string }> {
  return new Promise((resolve, reject) => {
    const client = new ssh2.Client();
    let settled = false;
    let offered = "";
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      client.end();
      reject(error);
    };
    // Refusing the key ends the connection with an error, a close, or both, in an order that isn't promised.
    const refusedKey = () => hostKey !== null && offered !== "" && offered !== hostKey;
    client.on("ready", () => {
      settled = true;
      resolve({ client, hostKey: offered });
    });
    client.on("close", () =>
      fail(refusedKey() ? new HostKeyMismatchError(offered) : new ConfigFetchError("the switch closed the connection")),
    );
    client.on("error", (error: Error & { level?: string }) => {
      if (refusedKey()) return fail(new HostKeyMismatchError(offered));
      // ssh2's messages name the failing step without echoing credentials ("All configured authentication methods
      // failed", "Timed out while waiting for handshake", "connect ECONNREFUSED 192.0.2.1:22").
      const reason =
        error.level === "client-authentication" ? "the switch refused the user or password" : error.message;
      fail(new ConfigFetchError(reason));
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

/**
 * Runs one exec command and returns what it printed, with the key the switch offered. IOS ends the session after it,
 * so each command signs in again.
 *
 * @throws {HostKeyMismatchError} When the switch offers another key than `hostKey`.
 * @throws {ConfigFetchError} When the switch can't be reached, refuses the login, or doesn't finish in time.
 */
export async function execOnce({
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
  const connection = await connect({ target, credentials, hostKey });
  const { client } = connection;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error: Error | null, output = "") => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      client.end();
      if (error) reject(error);
      else resolve({ output, hostKey: connection.hostKey });
    };
    const timer = setTimeout(
      () => finish(new ConfigFetchError(`no answer within ${COMMAND_TIMEOUT_MS / 1000} s`)),
      COMMAND_TIMEOUT_MS,
    );
    // Closed before the command's output ended: the switch dropped the session (an ACL, a full vty pool, a reload).
    client.on("close", () => finish(new ConfigFetchError("the switch closed the connection")));
    client.on("error", (error: Error) => finish(new ConfigFetchError(error.message)));
    client.exec(command, (error, stream) => {
      if (error) return finish(new ConfigFetchError(`the switch refused the command: ${error.message}`));
      const chunks: Buffer[] = [];
      stream.on("data", (chunk: Buffer) => chunks.push(chunk));
      stream.stderr.on("data", (chunk: Buffer) => chunks.push(chunk));
      stream.on("close", () => finish(null, Buffer.concat(chunks).toString("utf8")));
    });
  });
}

/*===== Interactive Shell =====*/
// Changing the config needs a shell: an exec channel takes one command and IOS closes it after (PLAN.md Step 0).

/** One prompt the shell waits for: the device name, a mode in parentheses, then `#` (or `>` below level 15). */
const PROMPT = /(?:^|\n)([\w.-]+(?:\([\w-]+\))?)([#>]) ?$/;
/** IOS asks before `no username` and a few others; Enter takes the default (yes). */
const CONFIRM = /\[confirm\] ?$/;
/** A shell command's own output must end within this long. */
const SHELL_COMMAND_TIMEOUT_MS = 20_000;

export type SwitchShell = {
  /** What the command printed (the echo and the next prompt left out); IOS's own `%` messages included. */
  run: (command: string) => Promise<string>;
  /** The prompt last seen, e.g. `s_111(config)#`. */
  prompt: () => string;
  close: () => void;
};

/**
 * Opens an interactive shell as an account of privilege 15 (its prompt ends in `#`), with paging off.
 *
 * @throws {HostKeyMismatchError} When the switch offers another key than `hostKey`.
 * @throws {ConfigFetchError} When the switch can't be reached, refuses the login, or the account lands below level 15.
 */
export async function openShell({
  target,
  credentials,
  hostKey,
}: {
  target: SshTarget;
  credentials: SshCredentials;
  hostKey: string | null;
}): Promise<SwitchShell> {
  const { client } = await connect({ target, credentials, hostKey });
  const stream = await new Promise<ClientChannel>((resolve, reject) =>
    client.shell({ term: "vt100", cols: 512, rows: 0 }, (error, channel) =>
      error ? reject(new ConfigFetchError(`the switch refused a shell: ${error.message}`)) : resolve(channel),
    ),
  );

  let buffer = "";
  let closed = false;
  let lastPrompt = "";
  let waiter: { resolve: (text: string) => void; reject: (error: Error) => void } | null = null;
  const check = () => {
    if (!waiter) return;
    const text = buffer.replaceAll("\r", "");
    if (CONFIRM.test(text)) {
      buffer = "";
      stream.write("\r");
      return;
    }
    const match = PROMPT.exec(text);
    if (!match) return;
    lastPrompt = `${match[1]}${match[2]}`;
    buffer = "";
    const current = waiter;
    waiter = null;
    current.resolve(text.slice(0, match.index));
  };
  stream.on("data", (chunk: Buffer) => {
    buffer += chunk.toString("utf8");
    check();
  });
  stream.on("close", () => {
    closed = true;
    waiter?.reject(new ConfigFetchError("the switch closed the session"));
    waiter = null;
  });
  client.on("error", (error: Error) => {
    waiter?.reject(new ConfigFetchError(error.message));
    waiter = null;
  });

  const waitForPrompt = () =>
    new Promise<string>((resolve, reject) => {
      if (closed) return reject(new ConfigFetchError("the switch closed the session"));
      const timer = setTimeout(() => {
        waiter = null;
        reject(new ConfigFetchError(`no prompt within ${SHELL_COMMAND_TIMEOUT_MS / 1000} s`));
      }, SHELL_COMMAND_TIMEOUT_MS);
      waiter = {
        resolve: (text) => {
          clearTimeout(timer);
          resolve(text);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      };
      check();
    });

  const run = async (command: string) => {
    stream.write(`${command}\r`);
    const text = await waitForPrompt();
    // The switch echoes the command on the first line.
    const lines = text.split("\n");
    return lines.slice(1).join("\n").trim();
  };
  const close = () => {
    stream.end();
    client.end();
  };

  try {
    await waitForPrompt();
    if (lastPrompt.endsWith(">")) {
      throw new ConfigFetchError("the account is below privilege 15: sign in with one that lands at the # prompt");
    }
    await run("terminal length 0");
    await run("terminal width 0");
  } catch (error) {
    close();
    throw error;
  }
  return { run, prompt: () => lastPrompt, close };
}

/*===== Terminal =====*/
// A person's terminal in the browser (`terminal.open`): a pty sized like the page's terminal, typed into as is.

/** An open terminal on a switch: its pty channel, and the connection to end with it. */
export type SwitchTerminal = { channel: ClientChannel; end: () => void };

/**
 * Signs in and opens a shell with a pty of the given size, for a person to type into. Unlike `openShell`, nothing is
 * waited for or typed: the caller relays the bytes both ways.
 *
 * @throws {HostKeyMismatchError} When the switch offers another key than `hostKey`.
 * @throws {ConfigFetchError} When the switch can't be reached, refuses the login, or refuses a shell.
 */
export async function openTerminal({
  target,
  credentials,
  hostKey,
  cols,
  rows,
}: {
  target: SshTarget;
  credentials: SshCredentials;
  hostKey: string | null;
  cols: number;
  rows: number;
}): Promise<SwitchTerminal> {
  const { client } = await connect({ target, credentials, hostKey });
  try {
    const channel = await new Promise<ClientChannel>((resolve, reject) =>
      client.shell({ term: "xterm", cols, rows }, (error, opened) =>
        error ? reject(new ConfigFetchError(`the switch refused a shell: ${error.message}`)) : resolve(opened),
      ),
    );
    return { channel, end: () => client.end() };
  } catch (error) {
    client.end();
    throw error;
  }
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
