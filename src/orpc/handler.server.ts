import { COMMON_ERROR_STATUS_MAP, ORPCError, onError } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import { RequestLimitHandlerPlugin } from "@orpc/server/plugins";

import { createLogger } from "#/lib/logger.server";
import type { RateLimitPolicy } from "#/lib/rate-limit.server";
import { ERROR_STATUS_MAP } from "#/orpc/errors";
import { assertWithinRateLimit } from "#/orpc/middleware/rate-limit/rate-limit.middleware";
import { router } from "#/orpc/router";
import { KEYSTROKE_RATE_LIMIT } from "#/orpc/terminal/procedure";

const log = createLogger("orpc");

/*===== Before The Body Is Read =====*/
// oRPC decodes the request body before any procedure middleware runs, so these two checks sit in front of it: a
// request they refuse costs no parsing.

// Its own counter, with the numbers of the policy the procedures apply (`#/orpc/implementer.server`). That one also
// counts the calls loaders make through the server client; sharing a counter would count every browser call twice.
const RPC_RATE_LIMIT: RateLimitPolicy = { name: "rpc", limit: 300, windowMs: 60_000 };

/**
 * A terminal's keys (`terminal.input`) are a call per burst of typing, one at a time, so fast typing alone would use
 * the general limit up. They are counted apart, with the numbers of the procedure's own policy (`KEYSTROKE_RATE_LIMIT`).
 */
const KEYSTROKE_PATH = "/rpc/terminal/input";

/**
 * Refuses a request another site made. Browsers send `Origin` with every POST, and the session cookie is
 * `SameSite=Lax`, which still travels with requests from a sibling subdomain (the error viewer's, for one). Requests
 * without the header don't come from a page.
 *
 * @throws `FORBIDDEN` when `Origin` names a host other than the one the request was sent to.
 */
function assertSameOrigin(headers: Headers): void {
  const origin = headers.get("origin");
  if (!origin) return;
  const host = URL.canParse(origin) ? new URL(origin).host : null;
  if (host !== headers.get("host")) {
    throw new ORPCError("FORBIDDEN", { message: "Cross-origin request.", data: { errors: [], fields: {} } });
  }
}

/*===== Body Size =====*/
/** Room for a procedure's JSON input. No procedure takes a file. */
const MAX_BODY_BYTES = 1024 * 1024;

/*===== Malformed Bodies =====*/
/**
 * Whether the error is a request body that couldn't be decoded: broken JSON, or multipart data without its boundary.
 * oRPC answers those with `BAD_REQUEST`, but the interceptor sees the parser's own error first. Anyone can send one,
 * so it is a client error, and logging it as a server error would let a script fill the error viewer.
 */
function isMalformedBody(err: unknown): boolean {
  if (err instanceof SyntaxError) return true;
  return err instanceof TypeError && err.message.startsWith("Failed to parse body as FormData");
}

/*===== RPC Handler =====*/
function createHandler({
  maxBodySize,
  rateLimit,
  keystrokeRateLimit,
}: {
  maxBodySize: number;
  rateLimit: RateLimitPolicy;
  keystrokeRateLimit: RateLimitPolicy;
}) {
  return new RPCHandler(router, {
    errorStatusMap: { ...COMMON_ERROR_STATUS_MAP, ...ERROR_STATUS_MAP },
    // Rejects a larger body with `PAYLOAD_TOO_LARGE`, also when it is sent without a `Content-Length`.
    plugins: [new RequestLimitHandlerPlugin({ maxBodySize })],
    interceptors: [
      // Failures before the procedure runs (e.g. an undecodable body) never reach middleware, so they are logged here.
      // The interceptor sees every error, though: client errors are expected (debug level), and server errors the
      // global middleware already logged carry an `errorId`.
      onError((err) => {
        if (!(err instanceof ORPCError) || err.code !== "INTERNAL_SERVER_ERROR") {
          if (err instanceof ORPCError) return log.debug({ err }, "client error");
          if (isMalformedBody(err)) return log.debug({ err }, "client error: malformed request body");
          return log.error({ err }, "handler error");
        }
        const errorId: unknown = (err.data as { errorId?: unknown } | undefined)?.errorId;
        if (typeof errorId !== "string") log.error({ err }, "handler error");
      }),
      // After `onError`, so a refusal is logged like any other client error.
      ({ request, context, next }) => {
        assertSameOrigin(context.headers);
        const keystroke = new URL(String(request.url), "http://rpc").pathname === KEYSTROKE_PATH;
        assertWithinRateLimit({ headers: context.headers, policy: keystroke ? keystrokeRateLimit : rateLimit });
        return next();
      },
    ],
  });
}

/**
 * HTTP adapter for the API, mounted at `/rpc/*` (see `src/routes/rpc/`).
 *
 * Only POST is accepted (oRPC's default), so a cross-site navigation can't trigger a procedure with the user's
 * cookies. Before a body is read, the request must come from this site and be within the rate limit, and the body is
 * capped at 1 MB.
 */
export const rpcHandler = createHandler({
  maxBodySize: MAX_BODY_BYTES,
  rateLimit: RPC_RATE_LIMIT,
  keystrokeRateLimit: { ...KEYSTROKE_RATE_LIMIT, name: "rpc-keystroke" },
});
