import { expect, test, type Page } from "@playwright/test";
import { BLACK_FRIDAY, blackFridayActive } from "../src/lib/black-friday";
import { devAuthEnabled } from "./env";

// The rotating banner above the navbar (src/components/announcement-rotator.tsx): one message at a
// time, every 5 seconds, each message one link. Signed-out visitors get a third message (the
// account offer); the pine sale message is shown through 31 Dec 2026, Utah time.

const PINE = "Pine & Ornament is 15% off through December, with a free bandana when you buy two sets.";
const SHIPPING = "Free standard shipping on orders of $150 or more.";
const ACCOUNT = "Create an account to get 10% off your first order.";
// During Black Friday week everyone gets the code reminder as the third message instead.
const BLACK_FRIDAY_TEXT = `Black Friday Sale: ${BLACK_FRIDAY.percentOff}% off all items with the code ${BLACK_FRIDAY.code}.`;
const ROTATES_WITHIN = 9_000;
const SALE_ENDS = Date.parse("2027-01-01T07:00:00Z");

const bar = (page: Page) => page.getByRole("region", { name: "Store notice" });
const shown = (page: Page) => bar(page).locator('p[data-active="true"]');

test.beforeEach(async ({ page }) => {
  test.skip(Date.now() >= SALE_ENDS, "The pine sale message has ended; the first message is now the shipping one.");
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  // Keep the pointer off the bar: hovering it holds the rotation.
  await page.mouse.move(640, 500);
});

test("shows the first message, then fades to the next by itself", async ({ page }) => {
  await expect(shown(page)).toHaveText(PINE);
  await expect(shown(page)).toHaveText(SHIPPING, { timeout: ROTATES_WITHIN });
  // Autoplay is silent: the live region stays empty.
  await expect(bar(page).getByRole("status")).toHaveText("");
});

test("each message is one link to the right place", async ({ page }) => {
  const links = bar(page).locator("a");
  await expect(links.first()).toHaveText(PINE);
  await expect(links.first()).toHaveAttribute("href", "/collections/all?print=pine-and-ornament");
  await expect(links.nth(1)).toHaveText(SHIPPING);
  await expect(links.nth(1)).toHaveAttribute("href", "/policies/shipping");
  if (blackFridayActive()) {
    await expect(links).toHaveCount(3);
    await expect(links.nth(2)).toHaveText(BLACK_FRIDAY_TEXT);
    await expect(links.nth(2)).toHaveAttribute("href", "/collections/all");
  } else if (devAuthEnabled) {
    await expect(links).toHaveCount(2);
  } else {
    await expect(links).toHaveCount(3);
    await expect(links.nth(2)).toHaveText(ACCOUNT);
    await expect(links.nth(2)).toHaveAttribute("href", "/auth/login");
  }
});

test("the pause button stops it and the play button starts it again", async ({ page }) => {
  await bar(page).getByRole("button", { name: "Pause announcements" }).click();
  const play = bar(page).getByRole("button", { name: "Play announcements" });
  await expect(play).toBeVisible();
  await page.mouse.move(640, 500);
  await page.waitForTimeout(7_000);
  await expect(shown(page)).toHaveText(PINE);
  await play.click();
  await page.mouse.move(640, 500);
  await expect(shown(page)).toHaveText(SHIPPING, { timeout: ROTATES_WITHIN });
});

test("hovering the bar holds it, and leaving lets it go on", async ({ page }) => {
  await page.mouse.move(640, 22);
  await page.waitForTimeout(7_000);
  await expect(shown(page)).toHaveText(PINE);
  await page.mouse.move(640, 500);
  await expect(shown(page)).toHaveText(SHIPPING, { timeout: ROTATES_WITHIN });
});

test("the previous and next buttons step, wrap around and announce the message politely", async ({ page }) => {
  const next = bar(page).getByRole("button", { name: "Next announcement" });
  const previous = bar(page).getByRole("button", { name: "Previous announcement" });
  await next.click();
  await expect(shown(page)).toHaveText(SHIPPING);
  await expect(bar(page).getByRole("status")).toHaveText(SHIPPING);
  await previous.click();
  await expect(shown(page)).toHaveText(PINE);
  await previous.click();
  await expect(shown(page)).toHaveText(blackFridayActive() ? BLACK_FRIDAY_TEXT : devAuthEnabled ? SHIPPING : ACCOUNT);
});

test("the controls are 44px targets and only the shown message can be tabbed to", async ({ page }) => {
  for (const name of ["Pause announcements", "Next announcement", "Previous announcement"]) {
    const box = (await bar(page).getByRole("button", { name }).boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await page.keyboard.press("Tab"); // skip link
  await page.keyboard.press("Tab");
  await expect(bar(page).getByRole("link", { name: PINE })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(bar(page).getByRole("button", { name: "Previous announcement" })).toBeFocused();
});

test("keyboard focus inside the bar holds the rotation", async ({ page }) => {
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(bar(page).getByRole("link", { name: PINE })).toBeFocused();
  await page.waitForTimeout(7_000);
  await expect(shown(page)).toHaveText(PINE);
});

test("on a phone the messages wrap, the controls are pause and next, and the height never changes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(bar(page).getByRole("button", { name: "Previous announcement" })).toBeHidden();
  const next = bar(page).getByRole("button", { name: "Next announcement" });
  const pause = bar(page).getByRole("button", { name: "Pause announcements" });
  for (const button of [next, pause]) {
    const box = (await button.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  const heights = new Set<number>();
  for (let i = 0; i < 3; i++) {
    heights.add((await bar(page).boundingBox())!.height);
    await next.click();
  }
  expect(heights.size).toBe(1);
  expect([...heights][0]).toBeLessThanOrEqual(56);
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("shows the first message, never rotates by itself, and the arrows step", async ({ page }) => {
    await page.goto("/");
    await page.mouse.move(640, 500);
    await expect(shown(page)).toHaveText(PINE);
    await expect(bar(page).getByRole("button", { name: /announcements$/ })).toHaveCount(0);
    await page.waitForTimeout(7_000);
    await expect(shown(page)).toHaveText(PINE);
    await bar(page).getByRole("button", { name: "Next announcement" }).click();
    await expect(shown(page)).toHaveText(SHIPPING);
    // The swap is instant: no fade.
    expect(await shown(page).evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration))).toBeLessThan(0.001);
  });
});
