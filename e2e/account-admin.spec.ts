import { expect, test } from "@playwright/test";
import { devAuthEnabled, devAuthIsAdmin, devAuthUser } from "./env";

// These rely on the DEV_AUTH_USER / DEV_AUTH_ADMIN override, which only works under `next dev`.
// They are skipped under `next start` (CI), where the override is deliberately disabled.
// Tagged @dev-auth so they can also be filtered with --grep / --grep-invert.

test.describe("dev sign-in override", { tag: "@dev-auth" }, () => {
  test("account page renders for the dev user", async ({ page }) => {
    test.skip(!devAuthEnabled, "Needs DEV_AUTH_USER under `next dev`.");
    await page.goto("/account");
    await expect(page.getByRole("heading", { level: 1, name: "Your account" })).toBeVisible();
    await expect(page.getByText(devAuthUser)).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  });

  test("admin dashboard renders for the dev admin", async ({ page }) => {
    test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true (and the email in ADMIN_EMAILS) under `next dev`.");
    await page.goto("/admin");
    await expect(page.getByRole("heading", { level: 1, name: "Orders at a glance" })).toBeVisible();
    await expect(page.getByRole("link", { name: "All orders" })).toBeVisible();
  });
});
