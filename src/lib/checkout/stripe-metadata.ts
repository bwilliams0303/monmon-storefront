// The metadata keys we write on Stripe objects at checkout and read back in the webhook. One place,
// so the writer (session-params.ts, start.ts) and the readers (orders/session.ts, orders/session-rules.ts,
// jobs/paid-without-order.ts) cannot drift apart. Sessions already in flight carry these exact strings,
// so never rename a value. No imports: src/jobs reaches this file.

/** On the Checkout Session itself. */
export const SESSION_METADATA = {
  /** Comma-separated stock hold ids. Present on every session this store creates. */
  holdIds: "holdIds",
  /** The deployment (AppStage) that created the session. */
  stage: "stage",
  /** Signed-in shopper's customer id; absent for guests. */
  customerId: "customerId",
  /** Our discount code id, set only when a one-off coupon was used. */
  discountCodeId: "discountCodeId",
} as const;

/** On each line's product (price_data.product_data.metadata). */
export const LINE_METADATA = {
  variantId: "variantId",
  /** Flag: the variant was on sale (value FLAG_ON). */
  onSale: "onSale",
  /** Flag: the $0 free bandana line (value FLAG_ON). */
  freeBandana: "freeBandana",
} as const;

/** On each shipping rate (shipping_rate_data.metadata). */
export const SHIPPING_RATE_METADATA = {
  service: "service",
} as const;

/** On the one-off coupon made for a cart with sale items. */
export const COUPON_METADATA = {
  discountCodeId: "discountCodeId",
} as const;

/** The value of the on/off flags above (Stripe metadata values are strings). */
export const FLAG_ON = "1";
