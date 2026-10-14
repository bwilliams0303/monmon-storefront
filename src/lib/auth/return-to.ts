/**
 * Accepts only a same-origin relative path ("/account?x=1"); anything else
 * (absolute URLs, "//host", backslashes, control characters, the auth routes
 * themselves) becomes the fallback. Use for every `returnTo`-style value.
 */
export function safeReturnTo(value: unknown, fallback = "/"): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return fallback;
  if (/[\u0000-\u001f\u007f]/.test(value)) return fallback;
  if (value === "/auth" || value.startsWith("/auth/")) return fallback;
  try {
    const parsed = new URL(value, "http://relative.invalid");
    if (parsed.origin !== "http://relative.invalid") return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
