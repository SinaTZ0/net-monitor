import { isIP } from "node:net";

import type { Database } from "#/db/client.server";
import { createLogger } from "#/lib/logger.server";
import { kindHasTerminal } from "#/lib/network-constants";
import { CLIENT_ADDRESS_HEADER } from "#/lib/rate-limit.server";
import { archiveAccount, targetOf } from "#/orpc/config/service";
import { ConfigFetchError, HostKeyMismatchError, openTerminal } from "#/orpc/config/ssh.server";
import type { SwitchTerminal } from "#/orpc/config/ssh.server";
import { recordEvents } from "#/orpc/event/record.server";
import { findTerminalDevice } from "#/orpc/terminal/repository";
import { attachTerminal, releaseTerminal, reserveTerminal } from "#/orpc/terminal/sessions.server";

const log = createLogger("terminal");

/*===== Opening a Terminal =====*/
export type TerminalStart =
  | { kind: "ready"; sessionId: string; terminal: SwitchTerminal }
  | { kind: "not-found" }
  | { kind: "no-account" }
  | { kind: "user-limit" }
  | { kind: "device-limit" }
  | { kind: "host-key-changed" }
  | { kind: "failed"; reason: string };

/**
 * Signs in to a switch with the monitor's own account (`SWITCH_SSH_USER`) and opens a terminal on it, refusing a switch
 * that offers another host key than the one the config archive pinned. Records a `terminal_opened` event: the switch
 * logs the monitor's account, whose logins and changes are the system's, so the event says which admin it was.
 *
 * On `ready` the caller owns the session: it relays `terminalOutput` and calls `releaseTerminal` when done.
 *
 * @param actor The admin's name, for the event.
 * @param headers The request's, for the admin's address.
 */
export async function startTerminal({
  db,
  deviceId,
  userId,
  actor,
  headers,
  cols,
  rows,
}: {
  db: Database;
  deviceId: number;
  userId: string;
  actor: string;
  headers: Headers;
  cols: number;
  rows: number;
}): Promise<TerminalStart> {
  const found = await findTerminalDevice({ db, deviceId });
  if (!found || !kindHasTerminal(found.kind)) return { kind: "not-found" };
  const account = archiveAccount();
  if (!account) return { kind: "no-account" };

  /*------ Place ------*/
  const place = reserveTerminal({ userId, deviceId });
  if (place.kind !== "reserved") return place;
  const { sessionId } = place;

  /*------ Sign In ------*/
  let terminal: SwitchTerminal;
  try {
    terminal = await openTerminal({
      target: targetOf(found),
      credentials: account,
      hostKey: found.hostKey ?? null,
      cols,
      rows,
    });
  } catch (error) {
    releaseTerminal(sessionId);
    if (error instanceof HostKeyMismatchError) return { kind: "host-key-changed" };
    if (error instanceof ConfigFetchError) return { kind: "failed", reason: error.message };
    throw error;
  }
  attachTerminal({ sessionId, terminal });

  /*------ Record ------*/
  try {
    const address = headers.get(CLIENT_ADDRESS_HEADER)?.trim() ?? "";
    await db.transaction((tx) =>
      recordEvents({
        db: tx,
        events: [{ type: "terminal_opened", deviceId, actorUser: actor, actorIp: isIP(address) ? address : null }],
      }),
    );
  } catch (error) {
    // No terminal without its record.
    releaseTerminal(sessionId);
    throw error;
  }
  log.info({ deviceId, userId }, "terminal opened");
  return { kind: "ready", sessionId, terminal };
}
