import { NextResponse, type NextRequest } from "next/server";
import { authConfig } from "@/lib/auth/config";
import { writeAuthTx } from "@/lib/auth/cookies";
import { DEV_SIGNED_OUT_COOKIE, devAuthEnabled } from "@/lib/auth/dev";
import { buildAuthorizeUrl, newAuthTx } from "@/lib/auth/login";
import { signInRateLimitResponse } from "@/lib/auth/sign-in-limit";
import { siteUrl } from "@/lib/site";

/**
 * Starts sign-in: remembers `state` and the PKCE verifier in a short-lived
 * httpOnly cookie, then sends the browser to Cognito's managed login.
 * `returnTo` is reduced to a same-origin path (open redirects are impossible).
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const tx = newAuthTx({ returnTo: params.get("returnTo"), provider: params.get("provider") });

  // Local development: Cognito is not available. Signing in just lifts a local sign-out, and the dev
  // override signs you back in.
  if (devAuthEnabled()) {
    const response = NextResponse.redirect(new URL(tx.returnTo, siteUrl()));
    response.cookies.delete(DEV_SIGNED_OUT_COOKIE);
    return response;
  }

  const limited = await signInRateLimitResponse();
  if (limited) return limited;

  await writeAuthTx(tx);
  const response = NextResponse.redirect(buildAuthorizeUrl(authConfig(), tx));
  response.headers.set("Cache-Control", "no-store");
  return response;
}
