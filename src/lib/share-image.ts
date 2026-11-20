import { SITE_NAME } from "@/lib/site";

/**
 * The share (Open Graph) picture for any page without one of its own: the Mon Mon logo on Warm
 * White, 1200x630 (public/brand/og-default.png). Relative URL; the root layout's metadataBase
 * makes it absolute.
 *
 * Next.js replaces a parent's whole `openGraph` object when a page sets its own, so every page
 * that sets `openGraph` must spread `DEFAULT_SHARE_IMAGES` (or pass its own images) to keep it.
 */
export const DEFAULT_SHARE_IMAGE = {
  url: "/brand/og-default.png",
  width: 1200,
  height: 630,
  alt: SITE_NAME,
} as const;

export const DEFAULT_SHARE_IMAGES = { images: [DEFAULT_SHARE_IMAGE] };

/** A page's own share pictures, or the default when it has none. */
export function shareImages<T>(own: readonly T[] | undefined): { images: (T | typeof DEFAULT_SHARE_IMAGE)[] } {
  return own && own.length > 0 ? { images: [...own] } : DEFAULT_SHARE_IMAGES;
}
