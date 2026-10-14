import "server-only";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { consumeRateLimit } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/rate-limit/client-ip";
import { SIGN_IN_IP_LIMIT } from "@/lib/rate-limit/limits";
import { siteUrl } from "@/lib/site";

/** Shown by /auth/error when a sign-in route was rate limited. */
export const TOO_MANY_SIGN_INS = "too_many_attempts";

/**
 * Counts one sign-in step (starting sign-in or Cognito's callback) for the caller's IP. Returns a
 * redirect to the error page when the IP is over SIGN_IN_IP_LIMIT, or null to carry on.
 */
export async function signInRateLimitResponse(): Promise<NextResponse | null> {
  const limit = await consumeRateLimit(getDb(), `sign-in:${await getClientIp()}`, SIGN_IN_IP_LIMIT);
  if (limit.allowed) return null;
  const response = NextResponse.redirect(new URL(`/auth/error?reason=${TOO_MANY_SIGN_INS}`, siteUrl()));
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Retry-After", String(limit.retryAfterSeconds));
  return response;
}
