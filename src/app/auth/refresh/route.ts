import { NextResponse, type NextRequest } from "next/server";
import { authConfig } from "@/lib/auth/config";
import { clearSessionCookies, readTokenCookies, writeSessionCookies } from "@/lib/auth/cookies";
import { safeReturnTo, sameOriginRedirectUrl } from "@/lib/auth/return-to";
import { resolveSession } from "@/lib/auth/tokens";
import { idTokenVerifier } from "@/lib/auth/verifier";
import { siteUrl } from "@/lib/site";

/**
 * The proxy sends browsers here when the ID token cookie has expired but a
 * refresh token is still around. Refreshes (cookies can only be written in a
 * route handler), then returns to the page. Falls back to signing in again.
 */
export async function GET(request: NextRequest) {
  const returnTo = safeReturnTo(request.nextUrl.searchParams.get("returnTo"), "/account");
  const tokens = await readTokenCookies();
  const resolved = await resolveSession(
    // Ignore any ID token that is still in the cookie: this route exists to replace it.
    { refreshToken: tokens.refreshToken },
    { verifier: idTokenVerifier(), endpoint: authConfig() },
  );

  let target: string;
  if (resolved.refreshed) {
    await writeSessionCookies(resolved.refreshed);
    target = returnTo;
  } else {
    // Rejected token: drop it. (A network or Cognito outage keeps the cookies for a later try.)
    if (resolved.clear) await clearSessionCookies();
    target = `/auth/login?${new URLSearchParams({ returnTo })}`;
  }
  const response = NextResponse.redirect(sameOriginRedirectUrl(target, siteUrl()));
  response.headers.set("Cache-Control", "no-store");
  return response;
}
