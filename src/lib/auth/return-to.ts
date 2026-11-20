const BASE = "http://relative.invalid";

/** True when a path would leave the site ("//host", backslashes) or land on the auth routes. */
function isUnsafePath(path: string): boolean {
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return true;
  const lower = path.toLowerCase();
  return lower === "/auth" || lower.startsWith("/auth/");
}

/**
 * Accepts only a same-origin relative path ("/account?x=1"); anything else
 * (absolute URLs, "//host", backslashes, control characters, the auth routes
 * themselves) becomes the fallback. Use for every `returnTo`-style value.
 *
 * The checks run on the input AND on the normalised result: `new URL()` removes
 * dot segments, so "/.//evil.example" or "/a/..//evil.example" would otherwise
 * come out as "//evil.example", and "/x/../auth/login" as an auth route.
 */
export function safeReturnTo(value: unknown, fallback = "/"): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048) return fallback;
  if (isUnsafePath(value)) return fallback;
  if (/[\u0000-\u001f\u007f]/.test(value)) return fallback;
  try {
    const parsed = new URL(value, BASE);
    if (parsed.origin !== BASE) return fallback;
    // An encoded slash or backslash in the path could turn into "//" or "\" if
    // anything downstream decodes it; no real page of ours needs one.
    if (/%2f|%5c/i.test(parsed.pathname)) return fallback;
    const decoded = decodeURIComponent(parsed.pathname);
    if (isUnsafePath(parsed.pathname) || isUnsafePath(decoded)) return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

/**
 * The absolute URL to redirect to for a site-relative `path`. A second line of
 * defence behind safeReturnTo: if the result is not on the site's own origin,
 * it is the home page instead.
 */
export function sameOriginRedirectUrl(path: string, siteOrigin: string): URL {
  const origin = new URL(siteOrigin).origin;
  const target = new URL(path, origin);
  return target.origin === origin ? target : new URL("/", origin);
}
