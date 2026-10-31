import { expect, test } from "@playwright/test";
import { devAuthEnabled } from "./env";

// The "create an account for 10% off" popup. It appears about 4 seconds after load, only for
// signed-out visitors, and never on the cart, auth, checkout, account, contact or admin pages.
// "Signed out" needs the dev sign-in override OFF (run with DEV_AUTH_USER= empty, or `next start`);
// the signed-in test needs it ON, so each side skips itself when the run can't prove it.

// The suite starts with the popup snoozed (playwright.config.ts); these tests need the real, unsnoozed behaviour.
test.use({ storageState: { cookies: [], origins: [] } });

const popup = (page: import("@playwright/test").Page) => page.getByRole("dialog", { name: /10% off/ });
const SHOWS_WITHIN = 9_000;

test.describe("welcome popup, signed out", () => {
  test.skip(devAuthEnabled, "Needs a signed-out run: set DEV_AUTH_USER= (empty) under `next dev`.");

  test("flies up on the home page after the delay, with the offer, a sign-up link and the small print", async ({ page }) => {
    await page.goto("/");
    await expect(popup(page)).toHaveCount(0);
    await expect(popup(page)).toBeVisible({ timeout: SHOWS_WITHIN });
    await expect(popup(page)).toContainText("Create an account with us to get 10% off of your first order!");
    await expect(popup(page)).toContainText("One-time code for new accounts, which also get our emails (unsubscribe any time). See our Terms.");
    await expect(popup(page).getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/policies/terms");
    await expect(popup(page).getByRole("link", { name: "Create an account" })).toHaveAttribute("href", "/auth/login");
    await expect(popup(page).getByRole("button", { name: "Maybe later" })).toBeVisible();
  });

  test("Escape closes it, and it stays closed after a reload", async ({ page }) => {
    await page.goto("/");
    await expect(popup(page)).toBeVisible({ timeout: SHOWS_WITHIN });
    await page.keyboard.press("Escape");
    await expect(popup(page)).toHaveCount(0);
    await page.reload();
    await page.waitForTimeout(5_000);
    await expect(popup(page)).toHaveCount(0);
  });

  test("the close button closes it, and it stays closed on another page", async ({ page }) => {
    await page.goto("/");
    await expect(popup(page)).toBeVisible({ timeout: SHOWS_WITHIN });
    await popup(page).getByRole("button", { name: "Close" }).click();
    await expect(popup(page)).toHaveCount(0);
    await page.goto("/collections/all");
    await page.waitForTimeout(5_000);
    await expect(popup(page)).toHaveCount(0);
  });

  test("Maybe later closes it too", async ({ page }) => {
    await page.goto("/");
    await expect(popup(page)).toBeVisible({ timeout: SHOWS_WITHIN });
    await popup(page).getByRole("button", { name: "Maybe later" }).click();
    await expect(popup(page)).toHaveCount(0);
  });

  test("Create an account leads to the sign-up entry page, which carries the agreement line", async ({ page }) => {
    await page.goto("/");
    await expect(popup(page)).toBeVisible({ timeout: SHOWS_WITHIN });
    await popup(page).getByRole("link", { name: "Create an account" }).click();
    await expect(page).toHaveURL(/\/auth\/login$/);
    await expect(
      page.getByText(
        "By creating an account you agree to our Terms and Privacy Policy, and you'll get our emails and offers. Unsubscribe any time.",
      ),
    ).toBeVisible();
    await expect(page.locator("#main").getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/policies/terms");
    await expect(page.locator("#main").getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/policies/privacy");
  });

  test("still works when browser storage throws", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new Error("storage blocked");
        },
      });
    });
    await page.goto("/");
    await expect(popup(page)).toBeVisible({ timeout: SHOWS_WITHIN });
    await page.keyboard.press("Escape");
    await expect(popup(page)).toHaveCount(0);
  });

  for (const path of ["/cart", "/auth/login", "/contact"]) {
    test(`does not show on ${path}`, async ({ page }) => {
      await page.goto(path);
      await page.waitForTimeout(5_500);
      await expect(popup(page)).toHaveCount(0);
    });
  }

  test("does not show if the visitor walks onto the cart before the delay ends", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: /^Bag|cart/i }).first().click();
    await expect(page).toHaveURL(/\/cart/);
    await page.waitForTimeout(5_500);
    await expect(popup(page)).toHaveCount(0);
  });
});

test.describe("welcome popup, signed in", () => {
  test.skip(!devAuthEnabled, "Needs DEV_AUTH_USER set under `next dev`.");

  test("never shows for a signed-in visitor", async ({ page }) => {
    await page.goto("/");
    await page.waitForTimeout(5_500);
    await expect(popup(page)).toHaveCount(0);
  });
});
