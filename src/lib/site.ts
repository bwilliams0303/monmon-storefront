/** TODO: confirm the store name (placeholder). */
export const SITE_NAME = "MonMon";

export const SITE_DESCRIPTION =
  "Custom clothing: tees, hoodies and sweatshirts made to be worn every day.";

const FALLBACK_SITE_URL = "http://localhost:3000";

/**
 * Public site origin without a trailing slash, from NEXT_PUBLIC_SITE_URL.
 * Falls back to localhost so builds and tests work without env configured;
 * every page that uses it renders dynamically, so the real value is read at runtime.
 */
export function siteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL;
  if (!raw) return FALLBACK_SITE_URL;
  try {
    return new URL(raw).origin;
  } catch {
    return FALLBACK_SITE_URL;
  }
}

/** Makes a stored image URL (relative `/seed/x.webp` or absolute CDN URL) absolute. */
export function absoluteUrl(pathOrUrl: string, base: string = siteUrl()): string {
  return new URL(pathOrUrl, base).toString();
}
