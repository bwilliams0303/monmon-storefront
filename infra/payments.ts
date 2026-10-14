// Is production running on Stripe SANDBOX (sk_test_) and Shippo TEST keys?
//
// While true, the production site is "browse only": products, prices, the cart and policies are
// visible but checkout is switched off and a site-wide "opening soon" banner is shown, so Stripe
// can review the site before live activation. It sets PAYMENTS_TEST_MODE=true on production's web
// function and hold-expiry cron function. src/lib/env.ts then REFUSES live keys in production
// (and requires them again when this is false). It changes nothing on other stages: staging and
// development always use test keys, with checkout open.
//
// FLIP THIS TO false at Stripe live activation, in the same release as: the live StripeSecretKey
// and ShippoApiToken secrets, a LIVE webhook endpoint with its StripeWebhookSecret, and a redeploy
// of production (docs/DEPLOYMENT.md, "Going live on production"). Flipping it without live keys,
// or setting live keys without flipping it, makes the site refuse to start.
export const productionUsesTestKeys = true;

/** Environment variables for the web and cron functions: only production on test keys sets one. */
export const paymentsEnvironment: Record<string, string> =
  $app.stage === "production" && productionUsesTestKeys ? { PAYMENTS_TEST_MODE: "true" } : {};
