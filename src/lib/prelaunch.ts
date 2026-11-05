// What a visitor may reach while the site is in prelaunch mode (isPrelaunch in src/lib/stage.ts).
// Shared by the proxy gate (src/proxy.ts) and the sitemap. Free of `server-only` so the proxy can use it.

/** The policy pages (src/app/policies/*). A test fails if a page is added there and not here. */
export const PRELAUNCH_POLICY_PATHS = [
  "/policies/privacy",
  "/policies/returns",
  "/policies/shipping",
  "/policies/terms",
] as const;

/** Pages and files that may be fetched with GET or HEAD, matched exactly (never by prefix). */
export const PRELAUNCH_READ_PATHS: ReadonlySet<string> = new Set([
  "/",
  ...PRELAUNCH_POLICY_PATHS,
  "/robots.txt",
  "/sitemap.xml",
  "/icon.png",
  "/favicon.ico",
]);

/** The only POSTs accepted: the signup form, and Stripe's signature-checked webhook. */
export const PRELAUNCH_POST_PATHS: ReadonlySet<string> = new Set(["/api/join", "/api/webhooks/stripe"]);

/** Brand images in public/brand: one plain file name, an image extension, nothing encoded or dotted. */
const BRAND_FILE = /^\/brand\/[A-Za-z0-9_-][A-Za-z0-9._-]*\.(?:png|jpe?g|webp|svg)$/;

/** The dev server's own files (hot reload and so on). Only ever allowed under `next dev`. */
const DEV_INTERNALS = /^\/(?:_next\/|__nextjs)/;

export function isPrelaunchReadable(pathname: string, development: boolean): boolean {
  if (PRELAUNCH_READ_PATHS.has(pathname) || BRAND_FILE.test(pathname)) return true;
  return development && DEV_INTERNALS.test(pathname);
}
