import { expect, test, type Page } from "@playwright/test";
import { deleteTestSocialPosts, insertTestSocialPosts } from "./db";

// "Follow us!" strip on the home page. These tests change the social_posts table, so they run one at a
// time; the e2e server is not production, so with no posts it shows eight labelled placeholder tiles.

test.describe.configure({ mode: "serial" });

const section = (page: Page) => page.locator('section[aria-labelledby="follow-heading"]');
const IG = "https://www.instagram.com/wearmonmon/";

test.beforeAll(deleteTestSocialPosts);
test.afterAll(deleteTestSocialPosts);

test("heading and the Instagram link, which opens in a new tab and says so", async ({ page }) => {
  await page.goto("/");
  const follow = section(page);
  await expect(follow.getByRole("heading", { level: 2, name: "Follow us!" })).toBeVisible();
  const link = follow.getByRole("link", { name: /@wearmonmon on Instagram/ });
  await expect(link).toHaveAttribute("href", IG);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", /noopener/);
  await expect(link).toHaveAccessibleName(/opens in a new tab/);
  await expect(follow.getByText("TikTok")).toHaveCount(0);
});

test("outside production with no posts, eight labelled placeholder tiles stand in", async ({ page }) => {
  await page.goto("/");
  const lists = section(page).locator("ul.follow-list");
  await expect(lists).toHaveCount(2);
  await expect(lists.first().getByText("Instagram photo")).toHaveCount(8);
  await expect(lists.first().getByRole("link")).toHaveCount(0);
});

test("with one to three posts only the heading and the link show", async ({ page }) => {
  await insertTestSocialPosts(3);
  try {
    await page.goto("/");
    await expect(section(page).getByRole("link", { name: /@wearmonmon on Instagram/ })).toBeVisible();
    await expect(section(page).locator("ul.follow-list")).toHaveCount(0);
    await expect(section(page).getByText("Instagram photo")).toHaveCount(0);
  } finally {
    await deleteTestSocialPosts();
  }
});

test.describe("with five posts", () => {
  test.beforeAll(() => insertTestSocialPosts(5));
  test.afterAll(deleteTestSocialPosts);

  test("each post is an upright photo print linking to its post, and the copy is hidden from assistive tech", async ({ page }) => {
    await page.goto("/");
    const lists = section(page).locator("ul.follow-list");
    await expect(lists).toHaveCount(2);
    const real = lists.first().getByRole("link", { name: "Instagram post, opens on instagram.com" });
    await expect(real).toHaveCount(5);
    await expect(real.first()).toHaveAttribute("href", /^https:\/\/www\.instagram\.com\/p\/e2e\d\/$/);
    await expect(real.first()).toHaveAttribute("target", "_blank");
    await expect(real.first()).toHaveAttribute("rel", /noopener/);
    await expect(real.first().locator("img")).toHaveAttribute("srcset", /400w, .* 800w/);
    // Upright: no rotation on any tile.
    const transforms = await lists.first().locator("figure.photo-print").evaluateAll((els) => els.map((el) => getComputedStyle(el).transform));
    expect(new Set(transforms)).toEqual(new Set(["none"]));
    // The second copy is aria-hidden and its links are out of the Tab order.
    await expect(lists.nth(1)).toHaveAttribute("aria-hidden", "true");
    const tabindexes = await lists.nth(1).locator("a").evaluateAll((els) => els.map((el) => el.getAttribute("tabindex")));
    expect(tabindexes).toEqual(["-1", "-1", "-1", "-1", "-1"]);
  });

  test("the row drifts left to right on a loop and the edges fade with a mask", async ({ page }) => {
    await page.goto("/");
    const track = section(page).locator(".follow-track");
    await section(page).locator(".follow-viewport").scrollIntoViewIfNeeded();
    await page.mouse.move(0, 0);
    expect(await track.evaluate((el) => getComputedStyle(el).animationName)).toBe("follow-slide");
    const x = () => track.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41);
    const a = await x();
    await page.waitForTimeout(600);
    const b = await x();
    expect(b).toBeGreaterThan(a);
    expect(b).toBeLessThanOrEqual(0);
    const mask = await section(page)
      .locator(".follow-viewport")
      .evaluate((el) => getComputedStyle(el).maskImage || getComputedStyle(el).webkitMaskImage);
    expect(mask).toContain("linear-gradient");
  });

  test("hovering pauses the row and the 44px button pauses and plays it", async ({ page }) => {
    await page.goto("/");
    const follow = section(page);
    const track = follow.locator(".follow-track");
    await follow.locator(".follow-viewport").scrollIntoViewIfNeeded();
    const state = () => track.evaluate((el) => getComputedStyle(el).animationPlayState);
    await page.mouse.move(0, 0);
    expect(await state()).toBe("running");

    await follow.locator(".follow-viewport").hover();
    expect(await state()).toBe("paused");
    await page.mouse.move(0, 0);

    const pause = follow.getByRole("button", { name: "Pause Instagram photos" });
    const box = (await pause.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    await pause.click();
    await page.mouse.move(0, 0);
    expect(await state()).toBe("paused");
    await follow.getByRole("button", { name: "Play Instagram photos" }).click();
    await page.mouse.move(0, 0);
    expect(await state()).toBe("running");
  });

  test("keyboard focus inside the row pauses it", async ({ page }) => {
    await page.goto("/");
    const follow = section(page);
    await follow.locator("ul.follow-list a").first().focus();
    expect(await follow.locator(".follow-track").evaluate((el) => getComputedStyle(el).animationPlayState)).toBe("paused");
  });

  test("with reduced motion nothing animates and the row scrolls sideways inside its box", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    const follow = section(page);
    const track = follow.locator(".follow-track");
    await follow.locator(".follow-viewport").scrollIntoViewIfNeeded();
    expect(await track.evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
    const viewport = follow.locator(".follow-viewport");
    expect(await viewport.evaluate((el) => getComputedStyle(el).overflowX)).toBe("auto");
    expect(await viewport.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await expect(follow.getByRole("button")).toHaveCount(0);
    await expect(follow.locator("ul.follow-list").nth(1)).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
});
