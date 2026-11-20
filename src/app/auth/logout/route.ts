import { NextResponse, type NextRequest } from "next/server";
import { authConfig } from "@/lib/auth/config";
import { clearSessionCookies, readTokenCookies } from "@/lib/auth/cookies";
import { DEV_SIGNED_OUT_COOKIE, devAuthEnabled } from "@/lib/auth/dev";
import { buildLogoutUrl } from "@/lib/auth/login";
import { revokeRefreshToken } from "@/lib/auth/tokens";
import { clearDiscountCode } from "@/lib/cart/store";
import { reportError } from "@/lib/monitoring";
import { siteUrl } from "@/lib/site";

/**
 * Sign out. POST only (a GET could be triggered by link prefetching or an
 * image tag). Clears our cookies (and any discount code applied in the cart), revokes the refresh token, then ends the
 * Cognito session through its logout endpoint, which returns to the site.
 *
 * Browsers send Origin on every form POST. It must be our own origin; if it is
 * missing, the browser must at least say the request is `same-origin`.
 */
export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  const sameOrigin =
    origin !== null
      ? origin === new URL(siteUrl()).origin
      : request.headers.get("sec-fetch-site") === "same-origin";
  if (!sameOrigin) return new NextResponse("Forbidden", { status: 403 });

  // Signing out must work even when the auth config is broken: report it, clear our cookies, go home.
  let config: ReturnType<typeof authConfig> | null = null;
  try {
    config = authConfig();
  } catch (error) {
    reportError(error, { label: "[auth] auth config unavailable during sign-out" });
  }
  const { refreshToken } = await readTokenCookies();
  // Signing out must always work: a failed revoke or a bad Cognito domain (a local .env.local
  // still holding a placeholder) is reported, and our cookies are cleared regardless.
  if (refreshToken && config) {
    try {
      await revokeRefreshToken(config, refreshToken);
    } catch (error) {
      reportError(error, { label: "[auth] refresh token revoke failed during sign-out" });
    }
  }
  await clearSessionCookies();
  // A discount code applied in the cart (a promo code needs a signed-in customer) does not outlive the sign-in.
  await clearDiscountCode();

  // Local development with the dev sign-in override: there is no Cognito session to end. Remember the
  // sign-out in this browser, or the override would sign the next request straight back in.
  if (devAuthEnabled()) {
    const response = NextResponse.redirect(`${siteUrl()}/`, 303);
    response.cookies.set(DEV_SIGNED_OUT_COOKIE, "1", { httpOnly: true, sameSite: "lax", path: "/" });
    response.headers.set("Cache-Control", "no-store");
    return response;
  }

  // 303 turns this POST into a GET of the Cognito logout URL (or our home page if it can't be built).
  let destination = `${siteUrl()}/`;
  if (config) {
    try {
      destination = buildLogoutUrl(config);
    } catch (error) {
      reportError(error, { label: "[auth] could not build the Cognito logout URL" });
    }
  }
  const response = NextResponse.redirect(destination, 303);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
