/**
 * Business values for the storefront.
 *
 * TODO: every value below is a PLACEHOLDER. The owner has not decided them yet;
 * confirm or change them here before launch. Nothing else in the code should
 * hardcode these numbers.
 */
export const STORE_CONFIG = {
  /** Flat shipping rate in cents (US only). PLACEHOLDER. */
  shippingFlatRateCents: 800,
  /** Items total (cents, after discounts, before tax and shipping) at or above which shipping is free. Owner set $120 (2026-10-30). */
  freeShippingThresholdCents: 12000,
  /** Most units of one variant in a cart. PLACEHOLDER. */
  maxQuantityPerLine: 10,
  /** Most distinct variants in a cart. PLACEHOLDER. */
  maxCartLines: 30,
  /** How long clicking Checkout holds stock, in minutes. PLACEHOLDER. */
  holdMinutes: 15,
  /** Customers can cancel for a full refund this long after ordering (minutes). Labels can't be bought until it passes. */
  cancelWindowMinutes: 60,
  /** Percent off in the one-time welcome code a new account gets (one per email address, ever). */
  welcomeOfferPercentOff: 10,
} as const;

/**
 * Stripe Checkout Sessions cannot expire sooner than 30 minutes after creation.
 * The 15-minute hold is enforced by our own job (Phase 5), not by Stripe.
 */
export const STRIPE_MIN_SESSION_MINUTES = 30;
