// Is production running on Stripe SANDBOX (sk_test_) and Shippo TEST keys?
//
// While true, PAYMENTS_TEST_MODE=true is set on production's web function and hold-expiry cron
// function. src/lib/env.ts then REFUSES live keys in production (and requires them again when
// this is false), and the store is always closed to the public, whatever `productionCheckoutOpen`
// (infra/store.ts) says. It changes nothing on other stages: staging and development always use
// test keys, with checkout open.
//
// Now false: Stripe live activation is done, so production takes the LIVE StripeSecretKey and
// ShippoApiToken secrets and a LIVE webhook endpoint with its StripeWebhookSecret. Set those
// secrets BEFORE deploying this (docs/DEPLOYMENT.md, "Going live on production"): with this false
// and test keys still set, the site refuses to start. Checkout stays closed to the public until
// `productionCheckoutOpen` is flipped; only admins can check out meanwhile.
export const productionUsesTestKeys = false;

/** Environment variables for the web and cron functions: only production on test keys sets one. */
export const paymentsEnvironment: Record<string, string> =
  $app.stage === "production" && productionUsesTestKeys ? { PAYMENTS_TEST_MODE: "true" } : {};
