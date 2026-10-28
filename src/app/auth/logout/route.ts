import { NextResponse, type NextRequest } from "next/server";
import { authConfig } from "@/lib/auth/config";
import { clearSessionCookies, readTokenCookies } from "@/lib/auth/cookies";
import { buildLogoutUrl } from "@/lib/auth/login";
import { revokeRefreshToken } from "@/lib/auth/tokens";
import { clearDiscountCode } from "@/lib/cart/store";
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

  const config = authConfig();
  const { refreshToken } = await readTokenCookies();
  if (refreshToken) await revokeRefreshToken(config, refreshToken);
  await clearSessionCookies();
  // A discount code applied in the cart (a promo code needs a signed-in customer) does not outlive the sign-in.
  await clearDiscountCode();

  // 303 turns this POST into a GET of the Cognito logout URL.
  const response = NextResponse.redirect(buildLogoutUrl(config), 303);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
