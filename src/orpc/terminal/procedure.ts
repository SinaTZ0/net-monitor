import type { RateLimitPolicy } from "#/lib/rate-limit.server";
import { base, keystrokeBase } from "#/orpc/implementer.server";
import { requireRoleMiddleware } from "#/orpc/middleware/auth/auth.middleware";
import { provideDbMiddleware } from "#/orpc/middleware/db/db.middleware";
import { rateLimitMiddleware } from "#/orpc/middleware/rate-limit/rate-limit.middleware";
import { startTerminal } from "#/orpc/terminal/service";
import { findTerminal, releaseTerminal, terminalOutput } from "#/orpc/terminal/sessions.server";
import { m } from "#/paraglide/messages";

/*===== Rate Limits =====*/
/** Each open signs in to a switch. */
const OPEN_RATE_LIMIT: RateLimitPolicy = { name: "terminal-open", limit: 20, windowMs: 60_000 };
/**
 * A call per burst of keys, one at a time (the next waits for the last): steady fast typing is a few a second. Shared
 * with the RPC handler's count of the same calls (`#/orpc/handler.server`).
 */
export const KEYSTROKE_RATE_LIMIT: RateLimitPolicy = { name: "terminal-input", limit: 1200, windowMs: 60_000 };

const failure = (text: string) => ({ data: { errors: [text], fields: {} } });
const closed = () => failure(m.terminal_closed());

/*===== Open =====*/
// Admins only: the terminal signs in as the monitor's own account, at privilege 15.
export const terminalOpenProcedure = base.terminal.open
  .use(rateLimitMiddleware(OPEN_RATE_LIMIT))
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async function* ({ context, input, errors, signal }) {
    const started = await startTerminal({
      db: context.db,
      deviceId: input.deviceId,
      userId: context.user.id,
      actor: context.user.name || context.user.email,
      headers: context.headers,
      cols: input.cols,
      rows: input.rows,
    });
    switch (started.kind) {
      case "not-found":
        throw errors.NOT_FOUND(failure(m.terminal_not_found()));
      case "no-account":
        throw errors.NOT_CONFIGURED(failure(m.setup_detail_no_account()));
      case "user-limit":
        throw errors.CONFLICT(failure(m.terminal_user_limit()));
      case "device-limit":
        throw errors.CONFLICT(failure(m.terminal_device_limit()));
      case "host-key-changed":
        throw errors.SWITCH_FAILED(failure(m.terminal_host_key_changed()));
      case "failed":
        throw errors.SWITCH_FAILED(failure(m.terminal_sign_in_failed({ reason: started.reason })));
    }

    // Ends with the switch's session, or when the page stops reading (the terminal closed, the tab gone): either way
    // the SSH connection is ended and its place freed.
    try {
      yield { kind: "ready", sessionId: started.sessionId };
      for await (const data of terminalOutput({ terminal: started.terminal, monitor: input.monitor, signal })) {
        yield { kind: "output", data };
      }
    } finally {
      releaseTerminal(started.sessionId);
    }
  });

/*===== Input =====*/
export const terminalInputProcedure = keystrokeBase.terminal.input
  .use(rateLimitMiddleware(KEYSTROKE_RATE_LIMIT))
  .use(requireRoleMiddleware("admin"))
  .handler(({ context, input, errors }) => {
    const terminal = findTerminal({ sessionId: input.sessionId, userId: context.user.id });
    if (!terminal) throw errors.NOT_FOUND(closed());
    terminal.channel.write(input.data);
  });

/*===== Resize =====*/
export const terminalResizeProcedure = base.terminal.resize
  .use(requireRoleMiddleware("admin"))
  .handler(({ context, input, errors }) => {
    const terminal = findTerminal({ sessionId: input.sessionId, userId: context.user.id });
    if (!terminal) throw errors.NOT_FOUND(closed());
    // ssh2 takes rows first; the pixel size is unknown and unused by IOS.
    terminal.channel.setWindow(input.rows, input.cols, 0, 0);
  });
