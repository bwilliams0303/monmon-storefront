// Where the hero video files live. Plain TypeScript with no `@/` imports and no `server-only`,
// because scripts/upload-hero-video.ts (plain Node) imports it too.

/** Folder in the images bucket. `v1` is bumped to `v2` when the video changes, so CDN caches never go stale. */
export const HERO_VIDEO_PREFIX = "site/hero/v1";

/** The three files served, with their Content-Type. The master file is never uploaded. */
export const HERO_VIDEO_FILES = {
  webm1080: { name: "hero-1080.webm", contentType: "video/webm" },
  mp41080: { name: "hero-1080.mp4", contentType: "video/mp4" },
  mp4720: { name: "hero-720.mp4", contentType: "video/mp4" },
} as const;

export type HeroVideoUrls = { webm1080: string; mp41080: string; mp4720: string };

export function heroVideoKey(fileName: string): string {
  return `${HERO_VIDEO_PREFIX}/${fileName}`;
}

/**
 * The public URL of each hero file under the images CDN (`IMAGES_CDN_URL`, built the way
 * `publicUrl()` in src/lib/images/storage.ts does). Returns null when the CDN is not configured
 * (the hero then shows the poster only), so a missing variable can never crash the home page.
 */
export function heroVideoUrls(imagesCdnUrl: string | undefined): HeroVideoUrls | null {
  const base = imagesCdnUrl?.trim().replace(/\/+$/, "");
  if (!base) return null;
  try {
    new URL(base);
  } catch {
    return null;
  }
  return {
    webm1080: `${base}/${heroVideoKey(HERO_VIDEO_FILES.webm1080.name)}`,
    mp41080: `${base}/${heroVideoKey(HERO_VIDEO_FILES.mp41080.name)}`,
    mp4720: `${base}/${heroVideoKey(HERO_VIDEO_FILES.mp4720.name)}`,
  };
}
