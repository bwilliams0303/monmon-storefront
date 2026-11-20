// Is production's checkout open to the public?
//
// While false, the production site is "store closed": products, prices, the cart and policies are
// visible, a site-wide "opening soon" banner is shown, and checkout is refused for everyone EXCEPT
// signed-in admins (so the owner can make one real purchase and refund it before launch). It sets
// STORE_CLOSED=true on production's web function only; staging is never closed.
//
// This is separate from `productionUsesTestKeys` (infra/payments.ts), which only chooses test or
// live Stripe/Shippo keys. Production on test keys is always closed regardless of this constant.
//
// Opened for launch on 2026-11-20 (owner). Set it back to false to close checkout to the public,
// then redeploy production
// (docs/DEPLOYMENT.md, "Going live on production").
export const productionCheckoutOpen = true;

/** Environment variables for the web function: only a closed production store sets one. */
export const storeEnvironment: Record<string, string> =
  $app.stage === "production" && !productionCheckoutOpen ? { STORE_CLOSED: "true" } : {};
