/**
 * What the current run can and can't do. Tests use these to skip themselves cleanly
 * (see the README, "End-to-end tests").
 */

/** The dev sign-in override only works under `next dev` (E2E_SERVER unset) with DEV_AUTH_USER set. */
export const devAuthUser =
  process.env.E2E_SERVER === "start" ? "" : (process.env.DEV_AUTH_USER ?? "").trim();
export const devAuthEnabled = devAuthUser !== "";
export const devAuthIsAdmin = devAuthEnabled && process.env.DEV_AUTH_ADMIN === "true";

/** A real Stripe TEST key (not the "sk_test_placeholder" from the docs and CI). */
const stripeKey = process.env.STRIPE_SECRET_KEY ?? "";
export const hasRealStripeTestKey =
  stripeKey.startsWith("sk_test_") && !stripeKey.toLowerCase().includes("placeholder");

/** The Stripe-hosted checkout tests also need an explicit opt-in. */
export const stripeE2eEnabled = hasRealStripeTestKey && process.env.E2E_STRIPE === "1";
