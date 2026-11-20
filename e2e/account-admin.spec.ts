import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createPool } from "../src/lib/db/connect";
import { deleteTestOrder, insertTestOrder } from "./db";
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
    await expect(request).toHaveAttribute("href", "/contact?topic=account");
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

  test("Buy label asks first, and saying no buys nothing", async ({ page }) => {
    test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true (and the email in ADMIN_EMAILS) under `next dev`.");
    // Old enough to be past the cancel window, so the Buy label button shows.
    const order = await insertTestOrder({
      sessionId: `cs_test_e2e_${randomUUID()}`,
      secondsAgo: 3 * 24 * 3600,
      items: [{ name: "E2E Tee", variantLabel: "M", unitPriceCents: 3000, quantity: 1 }],
    });
    // The button only shows once at least one package size exists; add a throwaway one.
    const pool = createPool(process.env.DATABASE_URL!);
    const presetName = `E2E box ${randomUUID()}`;
    await pool.query(
      "insert into package_presets (name, length_in, width_in, height_in, weight_oz) values ($1, 10, 8, 2, 8)",
      [presetName],
    );
    try {
      await page.goto(`/admin/orders/${order.id}`);
      const buy = page.getByRole("button", { name: "Buy label", exact: true });
      let message = "";
      page.once("dialog", (dialog) => {
        message = dialog.message();
        void dialog.dismiss();
      });
      await buy.click();
      expect(message).toBe(
        "Buy a shipping label for this order? This charges the store's Shippo account and cannot be undone.",
      );
      // Dismissed: the form was not submitted, so the button never switched to "Buying label...".
      await expect(page.getByRole("button", { name: "Buying label..." })).toHaveCount(0);
      await expect(buy).toBeVisible();
    } finally {
      await pool.query("delete from package_presets where name = $1", [presetName]);
      await pool.end();
      await deleteTestOrder(order.id);
    }
  });
});
