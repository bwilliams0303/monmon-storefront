import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { logSecurityEvent } from "@/lib/monitoring";
import { authConfig } from "./config";
import { clearSessionCookies, readTokenCookies, writeSessionCookies } from "./cookies";
import { ID_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from "./constants";
import { upsertRequestCustomer } from "./request-customer";
import { devSession } from "./dev";
import { isAdminSession, type Session } from "./session";
import { resolveSession } from "./tokens";
import { idTokenVerifier } from "./verifier";

// Data access layer: the real authentication and authorization checks. src/proxy.ts
// only does an optimistic cookie check; every protected page and server action calls
// these functions itself.

/**
 * The verified session, or null. Verifies the ID token cookie; if it is
 * missing or expired and a refresh token exists, refreshes it. When called
 * from a route handler or server action the new token is stored; while
 * rendering a page cookies are read-only, so the refreshed session is used for
 * this request only (the proxy sends expired browsers through /auth/refresh first).
 */
export const getSession = cache(async (): Promise<Session | null> => {
  const dev = devSession(await cookies());
  if (dev) return dev;

  const tokens = await readTokenCookies();
  if (!tokens.idToken && !tokens.refreshToken) return null;

  const config = authConfig();
  const resolved = await resolveSession(tokens, {
    verifier: idTokenVerifier(),
    endpoint: config,
  });

  try {
    if (resolved.refreshed) await writeSessionCookies(resolved.refreshed);
    else if (resolved.clear) await clearSessionCookies();
  } catch {
    // Read-only cookie context (rendering a page).
  }
  return resolved.session;
});

/** Cheap, unverified check used only to pick "Sign in" vs "Account" in the header. */
export async function hasSessionCookie(): Promise<boolean> {
  const store = await cookies();
  if (devSession(store)) return true;
  return store.has(ID_TOKEN_COOKIE) || store.has(REFRESH_TOKEN_COOKIE);
}

function loginUrl(returnTo: string, provider?: "google"): string {
  const params = new URLSearchParams({ returnTo });
  if (provider) params.set("provider", provider);
  return `/auth/login?${params}`;
}

/** The signed-in session, or a redirect to sign in. `returnTo` must be a fixed internal path. */
export async function requireUser(returnTo = "/account"): Promise<Session> {
  const session = await getSession();
  if (!session) redirect(loginUrl(returnTo));
  return session;
}

/** The signed-in user and their customers row (created on demand). */
export async function requireCustomer(returnTo = "/account") {
  const session = await requireUser(returnTo);
  const customer = await upsertRequestCustomer(getDb(), session, authConfig().adminEmails);
  return { session, customer };
}

/**
 * Admin gate for every admin page and server action. ALL of these must hold:
 * signed in with Google, verified email on the ADMIN_EMAILS allow-list, and
 * membership of the Cognito `admin` group. Signed-out visitors are sent to
 * sign in with Google; anyone else gets a 404 so /admin does not reveal itself.
 */
export async function requireAdmin(returnTo = "/admin"): Promise<Session> {
  const session = await getSession();
  if (!session) redirect(loginUrl(returnTo, "google"));
  if (!isAdminSession(session, authConfig().adminEmails)) {
    logSecurityEvent({ event: "admin_denied", path: returnTo, email: session.email });
    notFound();
  }
  return session;
}
