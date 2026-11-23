import { expect, test } from "@playwright/test";
import { BLACK_FRIDAY, blackFridayActive } from "../src/lib/black-friday";

// The Black Friday sale popup: every visitor gets it about 4 seconds after load while the sale runs,
// in place of the create-an-account popup. Once closed it stays closed.

// The suite starts with the popup closed (playwright.config.ts); these tests need the real behaviour.
test.use({ storageState: { cookies: [], origins: [] } });
test.skip(!blackFridayActive(), "The Black Friday sale is over.");

const popup = (page: import("@playwright/test").Page) => page.getByRole("dialog", { name: "Black Friday Sale!" });
const SHOWS_WITHIN = 9_000;

test("opens as a modal with the offer and the code, in place of the account popup", async ({ page }) => {
  await page.goto("/");
  await expect(popup(page)).toBeVisible({ timeout: SHOWS_WITHIN });
  expect(await popup(page).evaluate((el) => el.matches(":modal"))).toBe(true);
  await expect(popup(page)).toContainText(`${BLACK_FRIDAY.percentOff}% OFF`);
  await expect(popup(page)).toContainText("all items when you use the code");
  await expect(popup(page)).toContainText(BLACK_FRIDAY.code);
  await expect(popup(page)).toContainText(`Ends ${BLACK_FRIDAY.endsLabel}.`);
  await expect(page.getByRole("dialog", { name: /10% off/ })).toHaveCount(0);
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

test("Shop the sale goes to Shop all and closes it", async ({ page }) => {
  await page.goto("/");
  await expect(popup(page)).toBeVisible({ timeout: SHOWS_WITHIN });
  await popup(page).getByRole("link", { name: "Shop the sale" }).click();
  await expect(page).toHaveURL(/\/collections\/all$/);
  await expect(popup(page)).toHaveCount(0);
});

test("does not open on the cart", async ({ page }) => {
  await page.goto("/cart");
  await page.waitForTimeout(5_000);
  await expect(popup(page)).toHaveCount(0);
});
