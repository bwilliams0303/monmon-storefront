import { NextResponse, type NextRequest } from "next/server";
import { ID_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from "@/lib/auth/constants";
import { devSession } from "@/lib/auth/dev";
import { ORIGIN_VERIFY_HEADER, originVerified } from "@/lib/origin-lock";
import { loadSecrets } from "@/lib/secrets/load";
import { siteUrl } from "@/lib/site";

/**
 * Origin lock. The server's Lambda function URL is public, so a request that skipped CloudFront
 * (and with it the staging password and the trusted client IP) is refused: CloudFront adds a secret
 * header to every request (infra/edge.ts) and this checks it. No ORIGIN_VERIFY_SECRET (next dev,
 * CI, e2e) means no check. A deployed stage (APP_STAGE staging or production) without the secret
 * refuses everything rather than silently running unlocked.
 */
const DEPLOYED_STAGES = new Set(["staging", "production"]);

function originLock(request: NextRequest): NextResponse | undefined {
  const secret = process.env.ORIGIN_VERIFY_SECRET;
  if (!secret && !DEPLOYED_STAGES.has(process.env.APP_STAGE ?? "")) return undefined;
  if (secret && originVerified(request.headers.get(ORIGIN_VERIFY_HEADER), secret)) return undefined;
  return new NextResponse(null, { status: 403, headers: { "Cache-Control": "no-store" } });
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
export async function proxy(request: NextRequest) {
  // Secrets come from Parameter Store on a deployed server; the origin lock needs one. A failed
  // load throws (no request passes) and the next request tries again.
  await loadSecrets();
  const locked = originLock(request);
  if (locked) return locked;

  const { pathname, search } = request.nextUrl;
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  const needsSession = isAdmin || pathname === "/account" || pathname.startsWith("/account/");
  if (!needsSession || devSession(request.cookies)) return NextResponse.next();

  const returnTo = `${pathname}${search}`;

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

// Every request that reaches the server, so the origin lock covers all of it. Only /account and
// /admin then need a session (checked in the function). Static files never reach the server: they
// are served from S3 by CloudFront.
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
