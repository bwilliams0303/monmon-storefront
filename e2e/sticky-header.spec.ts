import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { deleteTestOrder, insertTestOrder } from "./db";
import { devAuthIsAdmin } from "./env";
import { stubHeroVideo } from "./hero-video-stub";

// The rotating banner and the navbar are pinned together as one block
// (src/components/sticky-top-bars.tsx): they follow the visitor down the page, panels open under
// them, dialogs cover them, and anchors, focus and other sticky panels stop below them.

const DESKTOP = { width: 1440, height: 800 };
const PHONE = { width: 390, height: 844 };

async function scrollFarDown(page: Page) {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);
}

/** The bottom edge of the pinned stack (the header is its last child). */
const barsBottom = (page: Page) => page.evaluate(() => document.querySelector("header")!.getBoundingClientRect().bottom);

/** The pinned rotating banner: its box, whichever message is showing. */
const bannerBox = (page: Page) =>
  page.evaluate(() => {
    const r = document.querySelector('[role="region"][aria-label="Store notice"]')!.getBoundingClientRect();
    return { top: r.top, height: r.height };
  });

async function expectNoHorizontalScroll(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(client);
}

for (const [name, viewport] of [
  ["desktop", DESKTOP],
  ["phone", PHONE],
] as const) {
  test(`${name}: the logo, the shop links (desktop) and the cart stay in view after scrolling far down`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    await scrollFarDown(page);
    const header = page.locator("header");
    await expect(header.getByRole("link", { name: "Mon Mon, home" })).toBeInViewport({ ratio: 1 });
    await expect(header.getByRole("link", { name: /^Cart/ })).toBeInViewport({ ratio: 1 });
    if (name === "desktop") {
      await expect(header.getByRole("navigation", { name: "Shop" }).getByRole("link", { name: "Shop all" })).toBeInViewport({ ratio: 1 });
      // The 44px banner plus the navbar (two rows) stay slim on a laptop: never more than 150.
      expect(await barsBottom(page)).toBeLessThanOrEqual(150);
    } else {
      await expect(header.getByRole("button", { name: "Open menu" })).toBeInViewport({ ratio: 1 });
      expect(await barsBottom(page)).toBeLessThanOrEqual(110);
    }
    // The header is opaque dark olive (olive-night) and the banner is above it, both pinned to the top.
    expect(await header.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(47, 54, 36)");
    await expect(page.getByRole("region", { name: "Store notice" })).toBeInViewport({ ratio: 1 });
    expect((await bannerBox(page)).top).toBe(0);
    await expectNoHorizontalScroll(page);
  });
}

test("the banner keeps its height whichever message shows, so the pinned block never jumps", async ({ page }) => {
  for (const viewport of [DESKTOP, PHONE]) {
    await page.setViewportSize(viewport);
    await page.goto("/");
    const bar = page.getByRole("region", { name: "Store notice" });
    const next = bar.getByRole("button", { name: "Next announcement" });
    await expect(next).toBeVisible();
    const bannerHeights = new Set([(await bannerBox(page)).height]);
    const blockBottoms = new Set([await barsBottom(page)]);
    for (let i = 0; i < 3; i++) {
      await next.click();
      bannerHeights.add((await bannerBox(page)).height);
      blockBottoms.add(await barsBottom(page));
    }
    // One banner height and one block bottom for every message.
    expect(bannerHeights.size).toBe(1);
    expect(blockBottoms.size).toBe(1);
  }
});

test("the published bar height matches the pinned stack, so scroll-padding-top clears it", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await page.goto("/");
  await expect
    .poll(async () => {
      const padding = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0);
      return Math.abs(padding - (await barsBottom(page)));
    })
    .toBeLessThanOrEqual(1);
});

test("anchors on /details land below the pinned bars", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  for (const id of ["fabric", "collar", "romper"]) {
    await page.goto(`/details#${id}`);
    const target = page.locator(`section#${id}`);
    await expect(target).toBeInViewport();
    await expect.poll(async () => (await target.boundingBox())!.y).toBeGreaterThanOrEqual((await barsBottom(page)) - 1);
  }
});

test("the Help dropdown opens under the bar and above the page", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await page.goto("/");
  await scrollFarDown(page);
  await page.getByRole("button", { name: "Help", exact: true }).click();
  const menu = page.locator("#help-menu");
  await expect(menu).toBeVisible();
  const box = (await menu.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual((await barsBottom(page)) - 40);
  // The page content behind it does not cover it.
  const topElement = await page.evaluate(
    ([x, y]) => document.elementFromPoint(x, y)?.closest("#help-menu") !== null,
    [box.x + box.width / 2, box.y + 8],
  );
  expect(topElement).toBe(true);
});

test("the phone menu opens under the bar and scrolls by itself on a short screen, so every link is reachable", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 600 });
  await page.goto("/");
  await scrollFarDown(page);
  await page.getByRole("button", { name: "Open menu" }).click();
  const panel = page.locator("#mobile-menu");
  await expect(panel).toBeVisible();
  const box = (await panel.boundingBox())!;
  const bottom = await barsBottom(page);
  expect(Math.abs(box.y - bottom)).toBeLessThanOrEqual(2);
  // Capped to the room under the bars, and taller inside than it is shown.
  expect(box.y + box.height).toBeLessThanOrEqual(600 + 1);
  expect(await panel.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  // The last link can be scrolled into view and sits fully on screen.
  const last = panel.getByRole("link").last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
  // The pinned bar is still in place, and Escape closes the menu.
  expect(await barsBottom(page)).toBe(bottom);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
});

test("a dialog and its dim layer cover the pinned bar", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await page.goto("/products/pocket-tee");
  await page.getByRole("button", { name: "Size guide" }).click();
  const dialog = page.getByRole("dialog", { name: /Size guide/ });
  await expect(dialog).toBeVisible();
  // Points over the logo and the announcement bar belong to the dialog (its dim layer), not the header.
  for (const [x, y] of [
    [720, 68],
    [720, 18],
    [1316, 68],
  ]) {
    expect(await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest("header, [role=region]") === null, [x, y])).toBe(true);
  }
});

test("tabbing through the page never leaves a focused control hidden behind the bar", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto("/collections/all");
  // Scroll down first so the next Tab targets are well below the fold. (The skip link is excluded: it
  // shows itself at the very top of the page, above the bar, on purpose.)
  await page.evaluate(() => window.scrollTo(0, 600));
  for (let i = 0; i < 70; i++) {
    await page.keyboard.press("Tab");
    const hidden = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body || el.closest("header, [role=region]") || el.matches('a[href="#main"]')) return false;
      const rect = el.getBoundingClientRect();
      const bottom = document.querySelector("header")!.getBoundingClientRect().bottom;
      // Something taller than the room under the bar (a big product card) can't be shown whole, so it is let off.
      return rect.height > 0 && rect.height <= innerHeight - bottom && rect.top < bottom - 1;
    });
    expect(hidden, `Tab press ${i + 1} focused something under the bar`).toBe(false);
  }
});

test.describe("admin order list", { tag: "@dev-auth" }, () => {
  const created: number[] = [];
  test.afterAll(async () => {
    for (const id of created) await deleteTestOrder(id);
  });

  test("the selection bar sticks below the pinned bars, not under them", async ({ page }) => {
    test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true (and the email in ADMIN_EMAILS) under `next dev`.");
    const order = await insertTestOrder({
      sessionId: `cs_e2e_${randomUUID()}`,
      items: [{ name: "E2E Sticky Tee", variantLabel: "Black / M", unitPriceCents: 2500, quantity: 1 }],
    });
    created.push(order.id);
    await page.setViewportSize(DESKTOP);
    await page.goto("/admin/orders");
    await page.getByRole("checkbox").first().check();
    const bar = page.getByText(/\d+ selected/).locator("xpath=..");
    await expect(bar).toBeVisible();
    // It sticks 8px below the pinned bars (the page is too short here to scroll it).
    const stuckAt = await bar.evaluate((el) => parseFloat(getComputedStyle(el).top));
    expect(Math.abs(stuckAt - ((await barsBottom(page)) + 8))).toBeLessThanOrEqual(1);
  });
});

test("a malformed #hash in the address does not crash the page", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await stubHeroVideo(page);
  await page.goto("/#%E0%A4%A");
  // The hash is read in an effect after hydration, so give it time to run (and to fail, on old code).
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1000);
  await expect(page.locator("header")).toBeVisible();
  await expect(page.getByText(/something went wrong/i)).toHaveCount(0);
  expect(errors).toEqual([]);
});
