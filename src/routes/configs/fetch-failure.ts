import { m } from "#/paraglide/messages";

/*===== Fetch Failures =====*/
// A failed fetch keeps the SSH client's own words (`ssh.server.ts`): English, and the same few over and over ("Timed
// out while waiting for handshake" on twenty switches). The list groups them by what most likely went wrong and says so
// in the reader's language; the client's words stay beside it for whoever debugs.

export type FailureKind = "auth" | "timeout" | "closed" | "refused" | "unreachable" | "other";

// First match wins: the server's own sentences, then ssh2's and Node's.
const PATTERNS: [FailureKind, RegExp][] = [
  ["auth", /refused the user or password|authentication/i],
  ["timeout", /timed out|ETIMEDOUT/i],
  ["refused", /ECONNREFUSED/],
  ["unreachable", /EHOSTUNREACH|ENETUNREACH|EHOSTDOWN|ENOTFOUND/],
  ["closed", /connection lost|closed the connection|ECONNRESET|EPIPE/i],
];

export const failureKind = (error: string): FailureKind =>
  PATTERNS.find(([, pattern]) => pattern.test(error))?.[0] ?? "other";

/** Most likely first: how a group is titled, and what to check. */
export const FAILURE_TEXT: Record<FailureKind, { title: () => string; hint: () => string }> = {
  auth: { title: m.configs_failure_auth, hint: m.configs_failure_auth_hint },
  timeout: { title: m.configs_failure_timeout, hint: m.configs_failure_timeout_hint },
  closed: { title: m.configs_failure_closed, hint: m.configs_failure_closed_hint },
  refused: { title: m.configs_failure_refused, hint: m.configs_failure_refused_hint },
  unreachable: { title: m.configs_failure_unreachable, hint: m.configs_failure_unreachable_hint },
  other: { title: m.configs_failure_other, hint: m.configs_failure_other_hint },
};
