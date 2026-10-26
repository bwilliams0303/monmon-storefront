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

  test("account page has data controls: a deletion request link and the privacy policy", async ({ page }) => {
    test.skip(!devAuthEnabled, "Needs DEV_AUTH_USER under `next dev`.");
    await page.goto("/account");
    await expect(page.getByRole("heading", { level: 2, name: "Your information" })).toBeVisible();
    const request = page.getByRole("link", { name: "Request to delete your account and data" });
    await expect(request).toHaveAttribute("href", /^mailto:.*\?subject=Request%20to%20delete%20my%20account%20and%20data$/);
    await expect(page.getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "/policies/privacy");
  });

  test("admin reviews page tells the owner to approve honest reviews, good or bad", async ({ page }) => {
    test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true (and the email in ADMIN_EMAILS) under `next dev`.");
    await page.goto("/admin/reviews");
    await expect(page.getByRole("heading", { level: 2, name: "Which reviews to approve" })).toBeVisible();
    await expect(page.getByText(/Approve every honest review, good or bad/)).toBeVisible();
  });

  test("admin dashboard renders for the dev admin", async ({ page }) => {
    test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true (and the email in ADMIN_EMAILS) under `next dev`.");
    await page.goto("/admin");
    await expect(page.getByRole("heading", { level: 1, name: "Orders at a glance" })).toBeVisible();
    await expect(page.getByRole("link", { name: "All orders" })).toBeVisible();
  });

  test("orders list has the filters and, when there are orders, the selection controls", async ({ page }) => {
    test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true (and the email in ADMIN_EMAILS) under `next dev`.");
    await page.goto("/admin/orders?filter=all");
    await expect(page.getByRole("heading", { level: 1, name: "Orders" })).toBeVisible();
    const filters = page.getByRole("navigation", { name: "Order filters" });
    await expect(filters.getByRole("link", { name: "On hold" })).toBeVisible();
    await expect(filters.getByRole("link", { name: "To ship" })).toBeVisible();

    const selectAll = page.getByRole("checkbox", { name: "Select all orders on this page" });
    if ((await selectAll.count()) > 0) {
      await selectAll.check();
      await expect(page.getByText(/\d+ selected/)).toBeVisible();
      await page.getByRole("button", { name: /Actions/ }).click();
      await expect(page.getByRole("menuitem", { name: "Buy shipping labels..." })).toBeVisible();
      await page.getByRole("button", { name: "Clear" }).click();
      await expect(page.getByText(/\d+ selected/)).toHaveCount(0);
    }
  });
});
