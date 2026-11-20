import "server-only";
import { env } from "@/lib/env";
import { logSecurityEvent } from "@/lib/monitoring";

// An optional CAPTCHA adapter. Provider "none" (the default) does nothing. Cloudflare Turnstile
// turns on only when BOTH TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY are set. The site key is
// read at request time and handed to the page as a prop (it is public by design, but is not a
// NEXT_PUBLIC variable so it can change without a rebuild; the CSP in src/lib/security-headers.ts
// is built from the same two variables). The form never depends on Cloudflare being up: if the
// verification call itself fails, the message goes through and a security event is logged.

export type CaptchaConfig =
  | { provider: "none" }
  | { provider: "turnstile"; siteKey: string; secretKey: string };

export function captchaConfig(source: { TURNSTILE_SITE_KEY?: string; TURNSTILE_SECRET_KEY?: string } = env()): CaptchaConfig {
  const siteKey = source.TURNSTILE_SITE_KEY?.trim();
  const secretKey = source.TURNSTILE_SECRET_KEY?.trim();
  return siteKey && secretKey ? { provider: "turnstile", siteKey, secretKey } : { provider: "none" };
}

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TIMEOUT_MS = 4000;

/** "passed": proceed. "failed": missing or invalid token, ask the person to retry. "unavailable": Cloudflare couldn't be asked, proceed. */
export type CaptchaResult = "passed" | "failed" | "unavailable";

export async function verifyCaptcha(
  config: CaptchaConfig,
  token: unknown,
  clientIp: string,
  fetchImpl: typeof fetch = fetch,
): Promise<CaptchaResult> {
  if (config.provider === "none") return "passed";
  if (typeof token !== "string" || token === "" || token.length > 2048) return "failed";

  try {
    const body = new URLSearchParams({ secret: config.secretKey, response: token });
    // Only a real address helps Cloudflare; the "local"/"unknown" placeholders are left out.
    if (/^[0-9a-f:.]+$/i.test(clientIp) && clientIp.length > 2) body.set("remoteip", clientIp);
    const response = await fetchImpl(SITEVERIFY_URL, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      logSecurityEvent({ event: "captcha_unavailable", reason: `http_${response.status}` });
      return "unavailable";
    }
    const result = (await response.json()) as { success?: unknown; "error-codes"?: unknown } | null;
    if (result?.success === true) return "passed";
    // A wrong or missing secret is our misconfiguration, not the visitor's fault: don't lock everyone out.
    const codes = Array.isArray(result?.["error-codes"]) ? (result["error-codes"] as unknown[]) : [];
    if (codes.includes("invalid-input-secret") || codes.includes("missing-input-secret")) {
      logSecurityEvent({ event: "captcha_unavailable", reason: "bad_secret" });
      return "unavailable";
    }
    return "failed";
  } catch {
    logSecurityEvent({ event: "captcha_unavailable", reason: "request_failed" });
    return "unavailable";
  }
}
