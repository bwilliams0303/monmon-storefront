import { safeReturnTo } from "@/lib/auth/return-to";

/**
 * Where the sign-in buttons go. /auth/login/start is the route handler that remembers state and
 * sends the browser to Cognito. `returnTo` is reduced to a same-origin path here and again there.
 */
export function startSignInUrl(returnTo: unknown, provider?: "google"): string {
  const params = new URLSearchParams({ returnTo: safeReturnTo(returnTo, "/account") });
  if (provider) params.set("provider", provider);
  return `/auth/login/start?${params}`;
}
