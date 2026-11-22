import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { createPool } from "../src/lib/db/connect";

/**
 * The product gallery's larger view ("viewer") and silent videos. The test product gets two video
 * rows and one extra photo, made here and removed after. The "MP4" is a 15 KB silent WebM served
 * from this folder under an .mp4 address: Playwright's Chromium has no H.264 decoder, and CI has
 * no ffmpeg, so nothing is converted at test time.
 */
const SLUG = "zip-romper";
const ALT = "e2e-viewer";
const CLIP = readFileSync("e2e/fixtures/silent-clip.webm");

async function sql(text: string, params: unknown[] = []) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set (see README, e2e section).");
  const pool = createPool(url);
  try {
    return (await pool.query(text, params)).rows as Record<string, unknown>[];
  } finally {
    await pool.end();
  }
}

async function removeRows() {
  await sql("delete from images where alt like $1", [`${ALT}%`]);
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await removeRows();
  const [product] = await sql("select id from products where slug = $1", [SLUG]);
  // A real photo from public/photos (the /seed placeholders in the sample data are not shipped).
  const [u400, u800, u1600] = ["/photos/story-1-800.webp", "/photos/story-1-800.webp", "/photos/story-1-1200.webp"];
  const rows: [string, number, number, number, string | null][] = [
    [`${ALT} portrait video`, 98, 1200, 1600, "/e2e-video/portrait.mp4"],
    [`${ALT} navy photo`, 99, 1200, 1600, null],
    [`${ALT} wide video`, 100, 1200, 675, "/e2e-video/wide.mp4"],
  ];
  for (const [alt, position, width, height, video] of rows) {
    await sql(
      `insert into images (product_id, variant_id, alt, url_400, url_800, url_1600, width, height, position, video_url)
       values ($1, null, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [product.id, alt, u400, u800, u1600, width, height, position, video],
    );
  }
});

test.afterAll(removeRows);

test.beforeEach(async ({ page }) => {
  await page.route("**/e2e-video/*.mp4", (route) =>
    route.fulfill({ status: 200, contentType: "video/webm", body: CLIP }),
  );
});

const openers = (page: Page) => page.getByRole("button", { name: /^View larger/ });
/** The portrait video's own tile, so its Pause/Play button is never confused with the other video's. */
const portraitTile = (page: Page) => page.locator("li").filter({ has: videoOpener(page) });
const viewer = (page: Page) => page.locator("dialog.media-viewer");
const videoOpener = (page: Page) => page.getByRole("button", { name: "View larger: Video: e2e-viewer portrait video" });

async function openProduct(page: Page) {
  await page.goto(`/products/${SLUG}`);
  await expect(openers(page).first()).toBeVisible();
}

/** The gallery tile's video, waiting until it is on screen and playing. */
async function playingGalleryVideo(page: Page) {
  const opener = videoOpener(page);
  await opener.scrollIntoViewIfNeeded();
  const video = page.locator("ul[aria-label='Product images'] video").first();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused)).toBe(true);
  return video;
}

async function activeLabel(page: Page) {
  return page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? "");
}

test("clicking a photo opens a larger view over a dimmed page", async ({ page }) => {
  await openProduct(page);
  const photo = page.getByRole("button", { name: "View larger: e2e-viewer navy photo" });
  await photo.scrollIntoViewIfNeeded();
  const thumb = await photo.boundingBox();
  await photo.click();

  await expect(viewer(page)).toBeVisible();
  const backdrop = await viewer(page).evaluate((el) => getComputedStyle(el, "::backdrop").backgroundColor);
  expect(backdrop).toMatch(/^rgba\(.*,\s*0\.[3-9]\d*\)$/);

  const big = await viewer(page).locator("img").boundingBox();
  const size = page.viewportSize()!;
  expect(big!.height).toBeGreaterThan(thumb!.height * 1.5);
  expect(big!.height).toBeLessThanOrEqual(size.height);
  expect(big!.width).toBeLessThanOrEqual(size.width);
  // Never cropped: shown whole inside its own box.
  await expect(viewer(page).locator("img")).toHaveCSS("object-fit", "contain");

  const overflow = await page.evaluate(() => getComputedStyle(document.documentElement).overflow);
  expect(overflow).toBe("hidden");
});

test("every photo and video has the expand hint in its corner", async ({ page }) => {
  await openProduct(page);
  const count = await openers(page).count();
  expect(count).toBeGreaterThanOrEqual(4);
  for (let i = 0; i < count; i++) {
    await expect(openers(page).nth(i).locator("span[aria-hidden='true'] svg")).toHaveCount(1);
  }
  await page.locator("ul[aria-label='Product images']").screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/gallery-indicators.png` : undefined });
});

for (const how of ["Close button", "Escape", "backdrop click"] as const) {
  test(`${how} closes the viewer and focus goes back to the photo`, async ({ page }) => {
    await openProduct(page);
    const photo = page.getByRole("button", { name: "View larger: e2e-viewer navy photo" });
    await photo.scrollIntoViewIfNeeded();
    await photo.click();
    await expect(viewer(page)).toBeVisible();

    if (how === "Close button") await viewer(page).getByRole("button", { name: "Close" }).click();
    if (how === "Escape") await page.keyboard.press("Escape");
    if (how === "backdrop click") await page.mouse.click(8, page.viewportSize()!.height / 2);

    await expect(viewer(page)).toHaveCount(0);
    expect(await activeLabel(page)).toBe("View larger: e2e-viewer navy photo");
    expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe("");
  });
}

test("Close is focused first and visible", async ({ page }) => {
  await openProduct(page);
  await openers(page).first().click();
  await expect(viewer(page).getByRole("button", { name: "Close" })).toBeFocused();
});

test("next, previous and the arrow keys move between items and show the position", async ({ page }) => {
  await openProduct(page);
  const total = await openers(page).count();
  await openers(page).first().click();
  const live = viewer(page).locator("[aria-live=polite]");
  await expect(viewer(page).getByText(`1 of ${total}`, { exact: true })).toBeVisible();

  await viewer(page).getByRole("button", { name: /^Next/ }).click();
  await expect(viewer(page).getByText(`2 of ${total}`, { exact: true })).toBeVisible();
  await expect(live).toContainText(`2 of ${total}`);
  await page.keyboard.press("ArrowRight");
  await expect(viewer(page).getByText(`3 of ${total}`, { exact: true })).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await viewer(page).getByRole("button", { name: /^Previous/ }).click();
  await expect(viewer(page).getByText(`1 of ${total}`, { exact: true })).toBeVisible();
  // Wraps round.
  await page.keyboard.press("ArrowLeft");
  await expect(viewer(page).getByText(`${total} of ${total}`, { exact: true })).toBeVisible();
});

test("a gallery video autoplays muted; its pause button pauses it without opening the viewer", async ({ page }) => {
  await openProduct(page);
  const video = await playingGalleryVideo(page);
  expect(await video.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
  expect(await video.evaluate((v: HTMLVideoElement) => v.loop)).toBe(true);

  const pause = portraitTile(page).getByRole("button", { name: "Pause video" });
  expect((await pause.boundingBox())!.width).toBeGreaterThanOrEqual(44);
  await pause.click();
  await expect(viewer(page)).toHaveCount(0);
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  await expect(portraitTile(page).getByRole("button", { name: "Play video" })).toBeVisible();

  await portraitTile(page).getByRole("button", { name: "Play video" }).click();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false);
  await expect(viewer(page)).toHaveCount(0);
});

test("a video opens in the viewer, the gallery copy stops, and a click there pauses and resumes it", async ({ page }) => {
  await openProduct(page);
  const gallery = await playingGalleryVideo(page);
  await videoOpener(page).click();
  await expect(viewer(page)).toBeVisible();

  const copy = viewer(page).locator("video");
  await expect(copy).toHaveCount(1);
  expect(await copy.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
  await expect.poll(() => copy.evaluate((v: HTMLVideoElement) => !v.paused)).toBe(true);
  expect(await gallery.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);

  await viewer(page).getByRole("button", { name: "Pause video" }).click();
  await expect.poll(() => copy.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  await viewer(page).getByRole("button", { name: "Play video" }).click();
  await expect.poll(() => copy.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false);

  await page.keyboard.press("Escape");
  await expect(viewer(page)).toHaveCount(0);
  await expect.poll(() => gallery.evaluate((v: HTMLVideoElement) => !v.paused)).toBe(true);
});

test("no audio controls anywhere, in the gallery or the viewer", async ({ page }) => {
  await openProduct(page);
  await playingGalleryVideo(page);
  await videoOpener(page).click();
  await expect(viewer(page)).toBeVisible();
  const report = await page.evaluate(() => ({
    controls: document.querySelectorAll("video[controls], audio").length,
    unmuted: [...document.querySelectorAll("video")].filter((v) => !v.muted).length,
    videos: document.querySelectorAll("video").length,
  }));
  expect(report.videos).toBeGreaterThan(0);
  expect(report.controls).toBe(0);
  expect(report.unmuted).toBe(0);
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("videos do not autoplay, offer Play, and the viewer opens without animation", async ({ page }) => {
    await openProduct(page);
    await videoOpener(page).scrollIntoViewIfNeeded();
    const video = page.locator("ul[aria-label='Product images'] video").first();
    await page.waitForTimeout(800);
    expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
    expect(await video.evaluate((v: HTMLVideoElement) => v.preload)).toBe("none");
    await expect(portraitTile(page).getByRole("button", { name: "Play video" })).toBeVisible();

    await portraitTile(page).getByRole("button", { name: "Play video" }).click();
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused)).toBe(true);

    await page.getByRole("button", { name: "View larger: e2e-viewer navy photo" }).click();
    await expect(viewer(page)).toBeVisible();
    const duration = await viewer(page).locator(".viewer-box").evaluate((el) => getComputedStyle(el).animationName);
    expect(duration).toBe("none");
  });
});

test.describe("phone", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

  test("the viewer fits the screen with no sideways scroll, Close in reach; a swipe changes item", async ({ page }) => {
    await openProduct(page);
    const photo = page.getByRole("button", { name: "View larger: e2e-viewer navy photo" });
    await photo.scrollIntoViewIfNeeded();
    await photo.tap();
    await expect(viewer(page)).toBeVisible();

    const close = await viewer(page).getByRole("button", { name: "Close" }).boundingBox();
    expect(close!.x).toBeGreaterThanOrEqual(0);
    expect(close!.x + close!.width).toBeLessThanOrEqual(375);
    expect(close!.y).toBeGreaterThanOrEqual(0);
    expect(close!.height).toBeGreaterThanOrEqual(44);

    const img = await viewer(page).locator("img").boundingBox();
    expect(img!.width).toBeGreaterThan(300);
    expect(img!.width).toBeLessThanOrEqual(375);
    expect(img!.y + img!.height).toBeLessThanOrEqual(812);
    const scroll = await page.evaluate(() => ({
      page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      dialog: (document.querySelector("dialog.media-viewer") as HTMLElement).scrollWidth - 375,
    }));
    expect(scroll.page).toBeLessThanOrEqual(0);
    expect(scroll.dialog).toBeLessThanOrEqual(0);

    const before = await viewer(page).locator("[aria-live=polite]").innerText();
    await viewer(page).locator(".viewer-stage").evaluate((stage) => {
      const fire = (type: string, x: number) =>
        stage.dispatchEvent(new PointerEvent(type, { pointerType: "touch", clientX: x, clientY: 400, bubbles: true }));
      fire("pointerdown", 300);
      fire("pointerup", 120);
    });
    await expect(viewer(page).locator("[aria-live=polite]")).not.toHaveText(before);
    await expect(viewer(page)).toBeVisible();
  });

  test("scrolling the photo row sideways does not open the viewer", async ({ page }) => {
    await openProduct(page);
    const track = page.locator("ul[aria-label='Product images']");
    await track.evaluate((el) => el.scrollTo({ left: 200 }));
    await expect(viewer(page)).toHaveCount(0);
  });

  test("screenshots", async ({ page }) => {
    test.skip(!process.env.SHOTS, "only when SHOTS names a folder");
    await openProduct(page);
    await videoOpener(page).scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    await videoOpener(page).tap();
    await expect(viewer(page)).toBeVisible();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${process.env.SHOTS}/phone-viewer-video.png` });
  });
});

test("desktop screenshots", async ({ page }) => {
  test.skip(!process.env.SHOTS, "only when SHOTS names a folder");
  await page.setViewportSize({ width: 1440, height: 900 });
  await openProduct(page);
  const photo = page.getByRole("button", { name: "View larger: e2e-viewer navy photo" });
  await photo.scrollIntoViewIfNeeded();
  await photo.click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${process.env.SHOTS}/desktop-viewer-photo.png` });
  await page.keyboard.press("Escape");
  await playingGalleryVideo(page);
  await videoOpener(page).click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${process.env.SHOTS}/desktop-viewer-video.png` });
});

test("axe finds nothing in the gallery or the open viewer", async ({ page }) => {
  const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
  await openProduct(page);
  const gallery = await new AxeBuilder({ page }).include("ul[aria-label='Product images']").withTags(tags).analyze();
  expect(gallery.violations).toEqual([]);
  await openers(page).first().click();
  await expect(viewer(page)).toBeVisible();
  const open = await new AxeBuilder({ page }).include("dialog.media-viewer").withTags(tags).analyze();
  expect(open.violations).toEqual([]);
});
