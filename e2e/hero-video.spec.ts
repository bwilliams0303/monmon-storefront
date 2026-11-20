import { expect, test } from "@playwright/test";
import { stubHeroVideo } from "./hero-video-stub";

// The home hero video. CI has no S3 and no video files, so every request for a hero file is answered
// by stubHeroVideo with an empty 200; what is checked is which files the page asks for, and how the
// <video> is set up. (Real playback was checked by hand against the local S3 emulator.)

test("the server renders the poster as an img before any script runs", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");
  const poster = page.getByRole("main").locator("section").first().locator("img").first();
  await expect(poster).toHaveAttribute("src", "/photos/hero-poster.jpg");
  await expect(poster).toHaveAttribute("fetchpriority", "high");
  await expect(poster).toHaveAttribute("alt", "");
  await expect(page.locator("video")).toHaveCount(0);
  await context.close();
});

test("the video is muted, looping, inline, aria-hidden and not focusable", async ({ page }) => {
  await stubHeroVideo(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const video = page.locator("video");
  await expect(video).toHaveCount(1);
  for (const attribute of ["autoplay", "loop", "playsinline"]) await expect(video).toHaveAttribute(attribute, "");
  await expect(video).toHaveAttribute("preload", "metadata");
  await expect(video).toHaveAttribute("aria-hidden", "true");
  await expect(video).toHaveAttribute("tabindex", "-1");
  await expect(video).not.toHaveAttribute("controls", /.*/);
  expect(await video.evaluate((el: HTMLVideoElement) => el.muted)).toBe(true);
  // Poster first: until it plays, the video is transparent so a stalled file never shows black.
  await expect(video).toHaveCSS("opacity", "0");
  await expect(page.getByRole("button", { name: "Pause background video" })).toBeVisible();
});

test("the pause button toggles its label", async ({ page }) => {
  await stubHeroVideo(page);
  await page.goto("/");
  const button = page.getByRole("button", { name: "Pause background video" });
  const box = (await button.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  await button.click();
  await expect(page.getByRole("button", { name: "Play background video" })).toBeVisible();
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });
  test("no video and no video bytes: the poster only", async ({ page }) => {
    const requested = await stubHeroVideo(page);
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await expect(page.locator("video")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /background video/ })).toHaveCount(0);
    expect(requested).toEqual([]);
  });
});

test("a phone asks only for hero-720.mp4", async ({ page }) => {
  const requested = await stubHeroVideo(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.locator("video source")).toHaveCount(1);
  await expect.poll(() => requested.length).toBeGreaterThan(0);
  expect([...new Set(requested)]).toEqual(["hero-720.mp4"]);
});

test("a desktop asks for a 1080 file and never the 720", async ({ page }) => {
  const requested = await stubHeroVideo(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await expect(page.locator("video source")).toHaveCount(2);
  await expect.poll(() => requested.length).toBeGreaterThan(0);
  expect(requested.every((name) => name.startsWith("hero-1080."))).toBe(true);
  expect(requested).not.toContain("hero-720.mp4");
});
