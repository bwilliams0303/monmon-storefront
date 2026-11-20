import { z } from "zod";
import { siteUrl } from "@/lib/site";
import type { Session } from "./session";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const DEPLOYED_STAGES = new Set(["staging", "production"]);

let warned = false;

/**
 * Set by sign-out while the override is on, so signing out locally sticks (the override would
 * otherwise sign the very next request back in). Signing in again clears it.
 */
export const DEV_SIGNED_OUT_COOKIE = "mm_dev_signed_out";

/**
 * Lets a browser (the e2e lockout spec) act as an ordinary signed-in customer while the override
 * is on: the same user, but native sign-in and no admin group. It can only REMOVE privileges.
 */
export const DEV_NOT_ADMIN_COOKIE = "mm_dev_not_admin";

type CookieReader = { has(name: string): boolean };

/**
 * DEV-ONLY session override so account and admin pages can be built locally
 * (Cognito cannot run on a laptop).
 *
 *   DEV_AUTH_USER=someone@example.invalid   signs every request in as this user
 *   DEV_AUTH_ADMIN=true                     also puts them in the admin group, as a Google user
 *
 * Honored ONLY when `process.env.NODE_ENV === "development"` (`next dev`).
 * `next build` / `next start` always run with NODE_ENV "production", so the
 * override can never be switched on there; it is additionally ignored on a
 * deployed stage (APP_STAGE staging or production) and unless the site URL is
 * localhost. The request's Host header is never consulted. Admin pages still require DEV_AUTH_USER to be in
 * ADMIN_EMAILS: only the Cognito token is faked, not the rules.
 *
 * Returns null for a browser that signed out (DEV_SIGNED_OUT_COOKIE).
 */
export function devSession(cookies: CookieReader): Session | null {
  if (cookies.has(DEV_SIGNED_OUT_COOKIE)) return null;
  const session = configuredDevSession();
  if (session && cookies.has(DEV_NOT_ADMIN_COOKIE)) {
    return { ...session, groups: [], identityProvider: "Cognito" };
  }
  return session;
}

/** Whether the override is switched on at all, signed out or not. The sign-in and sign-out routes use this. */
export function devAuthEnabled(): boolean {
  return configuredDevSession() !== null;
}

function configuredDevSession(): Session | null {
  if (process.env.NODE_ENV !== "development") return null;
  if (DEPLOYED_STAGES.has(process.env.APP_STAGE ?? "")) return null;

  const email = z.email().safeParse(process.env.DEV_AUTH_USER?.trim().toLowerCase());
  if (!email.success) return null;

  let host: string;
  try {
    host = new URL(siteUrl()).hostname;
  } catch {
    return null;
  }
  if (!LOCAL_HOSTS.has(host)) {
    console.error(`DEV_AUTH_USER is ignored: NEXT_PUBLIC_SITE_URL host "${host}" is not local.`);
    return null;
  }

  const admin = process.env.DEV_AUTH_ADMIN === "true";
  if (!warned) {
    warned = true;
    console.warn(
      `\n!!! DEV AUTH OVERRIDE ACTIVE: every request is signed in as ${email.data}${admin ? " (admin)" : ""}. Development only; never set DEV_AUTH_USER in a deployed environment. !!!\n`,
    );
  }
  return {
    sub: `dev-${email.data}`,
    email: email.data,
    emailVerified: true,
    name: "Dev User",
    groups: admin ? ["admin"] : [],
    identityProvider: admin ? "Google" : "Cognito",
  };
}

/** Test helper. */
export function resetDevWarning(): void {
  warned = false;
}
