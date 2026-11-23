import { expect, test } from "@playwright/test";
import { blackFridayActive } from "../src/lib/black-friday";
import { devAuthEnabled } from "./env";

// The "create an account for 10% off" popup. It opens as a centred modal about 4 seconds after load,
// only for signed-out visitors, and never on the cart, auth, checkout, account, contact or admin
// pages. Once closed it stays closed for 14 days. The same offer is always one of the rotating
// messages in the top banner (src/components/announcement-rotator.tsx), for signed-out visitors only.
// "Signed out" needs the dev sign-in override OFF (run with DEV_AUTH_USER= empty, or `next start`);
// the signed-in test needs it ON, so each side skips itself when the run can't prove it.

// The suite starts with the popup snoozed (playwright.config.ts); these tests need the real, unsnoozed behaviour.
test.use({ storageState: { cookies: [], origins: [] } });

// The Black Friday popup replaces this one while the sale runs (src/components/site-popup.tsx).
test.skip(blackFridayActive(), "The account popup is off during the Black Friday sale.");

const popup = (page: import("@playwright/test").Page) => page.getByRole("dialog", { name: /10% off/ });
const bar = (page: import("@playwright/test").Page) => page.getByRole("region", { name: "Store notice" });
// The bar's account message (always in the page for signed-out visitors, visible when it is its turn).
const accountMessage = (page: import("@playwright/test").Page) => bar(page).locator('a[href="/auth/login"]');
const OFFER = "Create an account to get 10% off your next order.";
const BAR_OFFER = "Create an account to get 10% off your first order.";
const SHOWS_WITHIN = 9_000;

test.describe("welcome popup, signed out", () => {
  test.skip(devAuthEnabled, "Needs a signed-out run: set DEV_AUTH_USER= (empty) under `next dev`.");

  test("opens as a modal on the home page after the delay, with the offer, a sign-up link and the small print", async ({ page }) => {
    await page.goto("/");
    await expect(popup(page)).toHaveCount(0);
    await expect(accountMessage(page)).toHaveText(BAR_OFFER);
    await expect(popup(page)).toBeVisible({ timeout: SHOWS_WITHIN });
    expect(await popup(page).evaluate((el) => el.matches(":modal"))).toBe(true);
    await expect(popup(page)).toContainText(OFFER);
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

  // The popup opens by itself, often while someone is part way down the page with the keyboard:
  // closing it must put focus back where it was, not at the top of the page.
  for (const how of ["Escape", "Close", "Maybe later"] as const) {
    test(`closing it with ${how} puts keyboard focus back where it was`, async ({ page }) => {
      await page.goto("/");
      const shopNow = page.getByRole("link", { name: "Shop now", exact: true });
      await shopNow.focus();
      await expect(popup(page)).toBeVisible({ timeout: SHOWS_WITHIN });
      if (how === "Escape") await page.keyboard.press("Escape");
      else await popup(page).getByRole("button", { name: how }).click();
      await expect(popup(page)).toHaveCount(0);
      await expect(shopNow).toBeFocused();
    });
  }

  test("a click on the dimmed page outside the card closes it", async ({ page }) => {
    await page.goto("/");
    await expect(popup(page)).toBeVisible({ timeout: SHOWS_WITHIN });
    await page.mouse.click(5, 5);
    await expect(popup(page)).toHaveCount(0);
  });

  test("the bar's account message leads to the sign-up entry page", async ({ page }) => {
    await page.goto("/");
    await expect(popup(page)).toBeVisible({ timeout: SHOWS_WITHIN });
    await page.keyboard.press("Escape");
    await expect(accountMessage(page)).toHaveAttribute("href", "/auth/login");
    // Step to it (pine sale, shipping, account) and follow it; the pointer over the bar holds the rotation.
    const next = bar(page).getByRole("button", { name: "Next announcement" });
    await next.click();
    await next.click();
    await bar(page).getByRole("link", { name: BAR_OFFER }).click();
    await expect(page).toHaveURL(/\/auth\/login$/);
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

  test("the bar keeps the account message on the cart, where the popup never shows", async ({ page }) => {
    await page.goto("/cart");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(accountMessage(page)).toHaveText(BAR_OFFER);
  });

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

  test("never shows for a signed-in visitor, and the bar has no account message", async ({ page }) => {
    await page.goto("/");
    await page.waitForTimeout(5_500);
    await expect(popup(page)).toHaveCount(0);
    await expect(accountMessage(page)).toHaveCount(0);
  });
});
