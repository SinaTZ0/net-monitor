import { randomUUID } from "node:crypto";
import { StringDecoder } from "node:string_decoder";

import type { SwitchTerminal } from "#/orpc/config/ssh.server";

/*===== Open Terminals =====*/
// The terminals open in this process, by session ID. In memory: a terminal is one SSH connection held by this process,
// and `compose.prod.yaml` runs one app process. An app restart ends them all, as it ends their streams.

/**
 * A person can keep a few switches open side by side. A switch has few vty lines (5 on the 2960s unless configured
 * otherwise), and the config archive and setup sign in on them too, so terminals take at most two of a switch's.
 */
const MAX_PER_USER = 4;
const MAX_PER_DEVICE = 2;

type Entry = { userId: string; deviceId: number; terminal: SwitchTerminal | null };
const entries = new Map<string, Entry>();

const count = (match: (entry: Entry) => boolean) => [...entries.values()].filter(match).length;

/**
 * Takes a place for a terminal before signing in, so two opens at once can't both pass the limits.
 *
 * @returns The new session's ID, or which limit refused it. `release` gives the place back.
 */
export function reserveTerminal({
  userId,
  deviceId,
}: {
  userId: string;
  deviceId: number;
}): { kind: "reserved"; sessionId: string } | { kind: "user-limit" } | { kind: "device-limit" } {
  if (count((entry) => entry.userId === userId) >= MAX_PER_USER) return { kind: "user-limit" };
  if (count((entry) => entry.deviceId === deviceId) >= MAX_PER_DEVICE) return { kind: "device-limit" };
  const sessionId = randomUUID();
  entries.set(sessionId, { userId, deviceId, terminal: null });
  return { kind: "reserved", sessionId };
}

export function attachTerminal({ sessionId, terminal }: { sessionId: string; terminal: SwitchTerminal }): void {
  const entry = entries.get(sessionId);
  if (entry) entry.terminal = terminal;
  else terminal.end();
}

/** Ends the SSH connection, if it was made, and frees the place. Safe to call twice. */
export function releaseTerminal(sessionId: string): void {
  entries.get(sessionId)?.terminal?.end();
  entries.delete(sessionId);
}

/** The open terminal, if it is this user's: another admin's session ID types into nothing. */
export function findTerminal({ sessionId, userId }: { sessionId: string; userId: string }): SwitchTerminal | null {
  const entry = entries.get(sessionId);
  return entry?.userId === userId ? entry.terminal : null;
}

/*===== Output =====*/
/** Beyond this much unread output (a browser that stopped reading), the switch is paused until it catches up. */
const PAUSE_AT_CHARS = 256 * 1024;
/** The first prompt: the device name, then `#` (privilege 15) or `>`. */
const PROMPT = /(?:^|\n)[\w.-]+[#>] ?$/;
/** A login banner longer than this with no prompt after it: `terminal monitor` isn't typed. */
const PROMPT_SEARCH_CHARS = 16 * 1024;
/**
 * An idle switch prints nothing, and a generator waiting for output can't be stopped: a stream the page closed is
 * ended only at its next value. So an empty value goes out this often, and a page that is gone ends the session within
 * this long even if its request's abort never arrives.
 */
const HEARTBEAT_MS = 30_000;

/**
 * What the switch prints, as it comes: each value is everything that arrived since the last one was read, so a slow
 * reader gets fewer, larger pieces, and an empty one after `HEARTBEAT_MS` of quiet. Ends when the switch closes the
 * session (`exit`, its exec-timeout, a reload) or `signal` aborts (the page went away).
 *
 * @param monitor Type `terminal monitor` at the first prompt, so the switch's log messages show in this session.
 */
export async function* terminalOutput({
  terminal,
  monitor,
  signal,
}: {
  terminal: SwitchTerminal;
  monitor: boolean;
  signal: AbortSignal | undefined;
}): AsyncGenerator<string, void> {
  const { channel } = terminal;
  // A character split between two packets is held back until its last byte arrives.
  const decoder = new StringDecoder("utf8");
  let pending = "";
  let ended = false;
  let wake: (() => void) | null = null;
  let seen = monitor ? "" : null;

  const take = (chunk: Buffer) => {
    const text = decoder.write(chunk);
    pending += text;
    if (seen !== null) {
      seen += text.replaceAll("\r", "");
      if (PROMPT.test(seen)) {
        channel.write("terminal monitor\r");
        seen = null;
      } else if (seen.length > PROMPT_SEARCH_CHARS) {
        seen = null;
      }
    }
    if (pending.length > PAUSE_AT_CHARS) channel.pause();
    wake?.();
  };
  channel.on("data", take);
  channel.stderr.on("data", take);
  const end = () => {
    ended = true;
    wake?.();
  };
  channel.on("close", end);
  signal?.addEventListener("abort", end, { once: true });

  try {
    while (true) {
      // Output first: what came with the close (`exit`'s last line) still goes out.
      if (pending !== "" && !signal?.aborted) {
        const data = pending;
        pending = "";
        channel.resume();
        yield data;
        continue;
      }
      // Set by the close and by the abort.
      if (ended) break;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const quiet = await new Promise<boolean>((resolve) => {
        wake = () => resolve(false);
        timer = setTimeout(() => resolve(true), HEARTBEAT_MS);
      });
      clearTimeout(timer);
      wake = null;
      if (quiet) yield "";
    }
  } finally {
    signal?.removeEventListener("abort", end);
  }
}
