import { NextResponse, type NextRequest } from "next/server";
import { ID_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from "@/lib/auth/constants";
import { devSession } from "@/lib/auth/dev";
import { isPrelaunchReadable, PRELAUNCH_POST_PATHS } from "@/lib/prelaunch";
import { siteUrl } from "@/lib/site";
import { isPrelaunch } from "@/lib/stage";

/**
 * PRELAUNCH LOCKDOWN (PRELAUNCH=true, production only; see infra/store.ts). The first thing the
 * proxy does, for every request, on every path. Only the signup page, the policy pages and a few
 * files can be read, and only the signup form and the Stripe webhook can be posted to:
 *
 * - a `next-action` header is refused on ANY path: Next forwards a server action to whichever
 *   route it was posted to, so POST / with another page's action id could reach any action;
 * - GET and HEAD of anything not on the allow list is a TEMPORARY redirect home (never cached);
 * - every other method is refused, which also stops form posts to a page that carry a server
 *   action id in the body instead of the header.
 *
 * The gate lives here, not in a page or the CloudFront config, so it also covers requests that go
 * straight to the Lambda URL.
 */
function prelaunchGate(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  const deny = (status: number, body: string) =>
    new NextResponse(body, { status, headers: { "Cache-Control": "no-store" } });

  if (request.headers.has("next-action")) return deny(403, "Forbidden");

  if (request.method === "POST") {
    return PRELAUNCH_POST_PATHS.has(pathname) ? NextResponse.next() : deny(403, "Forbidden");
  }
  if (request.method !== "GET" && request.method !== "HEAD") return deny(403, "Forbidden");

  if (isPrelaunchReadable(pathname, process.env.NODE_ENV === "development")) return NextResponse.next();

  // 307, never 301/308: browsers keep a permanent redirect, and this one must end at launch.
  const response = NextResponse.redirect(new URL("/", siteUrl()), 307);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

/** Pages that need a signed-in session (the proxy matcher is wider than these). */
function needsSession(pathname: string): boolean {
  return (
    pathname === "/account" ||
    pathname.startsWith("/account/") ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/")
  );
}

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
  if (isPrelaunch()) return prelaunchGate(request);

  const { pathname, search } = request.nextUrl;
  if (!needsSession(pathname)) return NextResponse.next();
  if (devSession()) return NextResponse.next();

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

// Every request except Next's static files and the favicon. Prelaunch mode (above) must see every
// path; outside prelaunch, proxy() lets everything but /account and /admin straight through.
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico).*)"],
};
