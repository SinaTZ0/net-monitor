import { inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "#/db/client.server";
import { user } from "#/db/schema";
import { env } from "#/env.server";
import { PASSWORD_CHANGE_FORBIDDEN_CODE } from "#/lib/auth-constants";
import { auth } from "#/lib/auth.server";
import type { UserRole } from "#/lib/user-constants";

/*===== Password Change =====*/
// Runs against the real database (`DATABASE_URL`, after `pnpm db:migrate`). Better-Auth writes through its own adapter,
// so the accounts can't live in a rolled-back transaction: they are deleted afterwards (sessions and accounts cascade).

const stamp = Date.now();
const created: string[] = [];

afterAll(async () => {
  if (created.length > 0) await db.delete(user).where(inArray(user.id, created));
  await db.$client.end();
});

/** Makes an account with the given role and returns its session cookie. */
async function signedIn(role: UserRole, password: string): Promise<string> {
  const email = `password-test-${role}-${stamp}@example.com`;
  const context = await auth.$context;
  const account = await context.internalAdapter.createUser(
    { email, name: "Test", emailVerified: true, role },
    { method: "admin" },
  );
  created.push(account.id);
  await context.internalAdapter.linkAccount({
    userId: account.id,
    providerId: "credential",
    accountId: account.id,
    password: await context.password.hash(password),
  });

  const { headers } = await auth.api.signInEmail({ body: { email, password }, returnHeaders: true });
  return headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

/** Posts to Better-Auth's own `/change-password`, the way the browser does. */
function changePassword(cookie: string, body: { currentPassword: string; newPassword: string }) {
  return auth.handler(
    new Request(`${env.BETTER_AUTH_URL}/api/auth/change-password`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: env.BETTER_AUTH_URL, cookie },
      body: JSON.stringify(body),
    }),
  );
}

describe("change password", () => {
  it("refuses a viewer, even with the right current password", async () => {
    const cookie = await signedIn("viewer", "viewer-pass-1");
    const response = await changePassword(cookie, { currentPassword: "viewer-pass-1", newPassword: "viewer-pass-2" });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: PASSWORD_CHANGE_FORBIDDEN_CODE });
  });

  it("lets an admin change their own password, and only with the current one", async () => {
    const cookie = await signedIn("admin", "admin-pass-1");

    const wrong = await changePassword(cookie, { currentPassword: "not-it-at-all", newPassword: "admin-pass-2" });
    expect(await wrong.json()).toMatchObject({ code: "INVALID_PASSWORD" });

    const right = await changePassword(cookie, { currentPassword: "admin-pass-1", newPassword: "admin-pass-2" });
    expect(right.status).toBe(200);
  });
});
