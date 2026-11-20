/**
 * Business values for the storefront.
 *
 * The shipping prices and the free-shipping threshold are owner-set (2026-11-07). The values
 * marked PLACEHOLDER below are still waiting for the owner; confirm or change them here before
 * launch. Nothing else in the code should hardcode these numbers.
 */
export const STORE_CONFIG = {
  /** Standard shipping (USPS Ground Advantage) flat rate in cents, US only. Owner set $8 (2026-11-07). */
  shippingFlatRateCents: 800,
  /** Express shipping (USPS Priority Mail) flat rate in cents. Always charged, even when standard is free. Owner set $15 (2026-11-07). */
  expressShippingRateCents: 1500,
  /** Items total (cents, after discounts, before tax and shipping) at or above which STANDARD shipping is free. Owner set $150 (2026-11-07). */
  freeShippingThresholdCents: 15000,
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

/** The shop's time zone (Utah). Every "what day is it" and displayed date uses this one. */
export const SHOP_TIME_ZONE = "America/Denver";
