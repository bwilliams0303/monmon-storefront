import { expect, test } from "@playwright/test";
import { devAuthIsAdmin } from "./env";

// Needs the dev sign-in override (see account-admin.spec.ts), so it is skipped under `next start`.
test.describe("admin discount manager", { tag: "@dev-auth" }, () => {
  test("shows the thank-you offer, promo codes and one-time codes", async ({ page }) => {
    test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true (and the email in ADMIN_EMAILS) under `next dev`.");
    await page.goto("/admin/discounts");

    await expect(page.getByRole("heading", { level: 1, name: "Discount codes" })).toBeVisible();

    const thankYou = page.getByRole("region", { name: "Thank-you code in order emails" });
    await expect(thankYou).toBeVisible();
    await expect(thankYou.getByText(/Every order gets its own one-time code for .+ off, valid \d+ days\./)).toBeVisible();
    await expect(thankYou.getByText(/It starts working 1 hour after the order, and never if the order is canceled\./)).toBeVisible();
    await expect(thankYou.getByRole("button", { name: "Save" })).toBeVisible();

    await expect(page.getByRole("heading", { level: 2, name: "Promo codes" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Create code" })).toBeVisible();

    await expect(page.getByRole("heading", { level: 2, name: "One-time codes" })).toBeVisible();
    const search = page.getByRole("search");
    await expect(search.getByRole("textbox", { name: "Search by code or order number" })).toBeVisible();
  });

  test("searching one-time codes keeps the search in the address", async ({ page }) => {
    test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true (and the email in ADMIN_EMAILS) under `next dev`.");
    await page.goto("/admin/discounts");
    await page.getByRole("textbox", { name: "Search by code or order number" }).fill("MM-999999999");
    await page.getByRole("button", { name: "Search" }).click();

    await expect(page).toHaveURL(/q=MM-999999999/);
    await expect(page.getByText("No codes match that search.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Clear" })).toBeVisible();
  });

  test("on a phone only the tables scroll sideways, not the whole page", async ({ page }) => {
    test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true (and the email in ADMIN_EMAILS) under `next dev`.");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/discounts");
    await expect(page.getByRole("heading", { level: 1, name: "Discount codes" })).toBeVisible();
    const { scroll, inner } = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      inner: window.innerWidth,
    }));
    expect(scroll).toBeLessThanOrEqual(inner);
  });
});
