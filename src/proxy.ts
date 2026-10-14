import { NextResponse, type NextRequest } from "next/server";
import { ID_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from "@/lib/auth/constants";
import { devSession } from "@/lib/auth/dev";
import { siteUrl } from "@/lib/site";

/**
 * OPTIMISTIC check only: it looks for a cookie, it does not verify anything.
 * The real authentication and admin checks run on the server in
 * src/lib/auth/dal.ts (requireUser / requireCustomer / requireAdmin), which every
 * account and admin page and server action calls itself.
 *
 * - no cookies: send to sign in (admin goes straight to Google)
 * - only a refresh token (the ID token cookie expired): refresh, then come back
 */
export function proxy(request: NextRequest) {
  if (devSession()) return NextResponse.next();

  const { pathname, search } = request.nextUrl;
  const returnTo = `${pathname}${search}`;
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");

  if (request.cookies.has(ID_TOKEN_COOKIE)) return NextResponse.next();

  const target = request.cookies.has(REFRESH_TOKEN_COOKIE) ? "/auth/refresh" : "/auth/login";
  const query = new URLSearchParams({
    returnTo,
    ...(target === "/auth/login" && isAdmin ? { provider: "google" } : {}),
  });
  const response = NextResponse.redirect(new URL(`${target}?${query}`, siteUrl()));
  response.headers.set("Cache-Control", "no-store");
  return response;
}

// Only the pages that need a session. Not static assets, not the Stripe webhook, not /auth itself.
export const config = {
  matcher: ["/account/:path*", "/admin/:path*"],
};
