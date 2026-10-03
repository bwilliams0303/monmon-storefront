import "server-only";
import { env } from "@/lib/env";
import { siteUrl } from "@/lib/site";
import type { AuthConfig } from "./login";

export function authConfig(): AuthConfig & { userPoolId: string; adminEmails: string[] } {
  const e = env();
  const origin = siteUrl();
  return {
    userPoolId: e.COGNITO_USER_POOL_ID,
    clientId: e.COGNITO_CLIENT_ID,
    domain: e.COGNITO_DOMAIN,
    // Must match the callback / logout URLs registered on the Cognito app client (infra/auth.ts).
    redirectUri: `${origin}/auth/callback`,
    logoutUri: `${origin}/`,
    adminEmails: e.ADMIN_EMAILS,
  };
}
