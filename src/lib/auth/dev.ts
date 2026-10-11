import { z } from "zod";
import { siteUrl } from "@/lib/site";
import type { Session } from "./session";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

let warned = false;

/**
 * DEV-ONLY session override so account and admin pages can be built locally
 * (Cognito cannot run on a laptop).
 *
 *   DEV_AUTH_USER=someone@example.invalid   signs every request in as this user
 *   DEV_AUTH_ADMIN=true                     also puts them in the admin group, as a Google user
 *
 * Honored ONLY when `process.env.NODE_ENV === "development"` (`next dev`).
 * `next build` / `next start` always run with NODE_ENV "production", so the
 * override can never be switched on there; it is additionally ignored unless
 * the site URL is localhost. Admin pages still require DEV_AUTH_USER to be in
 * ADMIN_EMAILS: only the Cognito token is faked, not the rules.
 */
export function devSession(): Session | null {
  if (process.env.NODE_ENV !== "development") return null;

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
