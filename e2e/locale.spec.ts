import { expect, test } from "@playwright/test";

test("an English page is left-to-right, keeps its prefix, and switches back to Persian", async ({ page }) => {
  // Every page is behind sign-in, so the home page redirects, keeping the locale.
  await page.goto("/en");
  await expect(page).toHaveURL(/\/en\/auth\?redirectTo=/);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");

  await page.getByRole("link", { name: "فارسی" }).click();
  await expect(page).toHaveURL(/\/auth\?redirectTo=/);
  await expect(page).not.toHaveURL(/\/en\//);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
});
