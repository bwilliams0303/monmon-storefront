import type { Page } from "@playwright/test";

/** Every hero video file (webm and mp4) is served from under this path on the images CDN. */
export const HERO_FILES = /\/site\/hero\/v1\/hero-/;

/**
 * Answers every hero video request with an empty 200 and records the file names asked for.
 * CI has no S3 and no video files; on a machine with the S3 emulator the real video would keep
 * the network busy, so `waitForLoadState("networkidle")` on the home page would never settle.
 */
export async function stubHeroVideo(page: Page): Promise<string[]> {
  const requested: string[] = [];
  await page.route(HERO_FILES, async (route) => {
    requested.push(new URL(route.request().url()).pathname.split("/").pop()!);
    await route.fulfill({ status: 200, body: "" });
  });
  return requested;
}
