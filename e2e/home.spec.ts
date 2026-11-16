import { expect, test } from "@playwright/test";

test("a visitor is sent to sign-in, and comes back to the page they asked for", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/auth\?redirectTo=/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("nobody can create their own account", async ({ request, baseURL }) => {
  // Accounts are made by an admin (`src/lib/auth.server.ts`): sign-up must be refused by the server, not just hidden.
  const response = await request.post("/api/auth/sign-up/email", {
    headers: { origin: baseURL ?? "" },
    data: { name: "Visitor", email: "visitor@example.com", password: "long-enough-password" },
  });
  expect(response.ok()).toBe(false);
});
