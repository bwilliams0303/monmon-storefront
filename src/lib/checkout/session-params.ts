import type Stripe from "stripe";
import type { AppStage } from "@/lib/stage";
import { cancelWindowText } from "@/lib/orders/cancel-window";
import { STORE_CONFIG, STRIPE_MIN_SESSION_MINUTES } from "@/lib/store-config";

/** Stripe's product tax code for shipping charges. */
export const STRIPE_SHIPPING_TAX_CODE = "txcd_92010001";

/** One cart line as read from the database (never from the client). */
export type CheckoutItem = {
  variantId: number;
  productName: string;
  /** e.g. "Black / M" */
  variantLabel: string;
  unitPriceCents: number;
  quantity: number;
  stripeTaxCode: string;
};

export function subtotalCents(items: readonly CheckoutItem[]): number {
  return items.reduce((sum, item) => sum + item.unitPriceCents * item.quantity, 0);
}

type ShippingOption = Stripe.Checkout.SessionCreateParams.ShippingOption;

function shippingOption(displayName: string, amountCents: number): ShippingOption {
  return {
    shipping_rate_data: {
      type: "fixed_amount",
      display_name: displayName,
      fixed_amount: { amount: amountCents, currency: "usd" },
      tax_behavior: "exclusive",
      tax_code: STRIPE_SHIPPING_TAX_CODE,
    },
  };
}

/**
 * Free shipping only when the subtotal reaches the threshold; otherwise the
 * flat rate. Exactly one option is offered.
 */
export function buildShippingOptions(subtotal: number): ShippingOption[] {
  return subtotal >= STORE_CONFIG.freeShippingThresholdCents
    ? [shippingOption("Free shipping", 0)]
    : [shippingOption("Standard shipping", STORE_CONFIG.shippingFlatRateCents)];
}

export function buildLineItems(
  items: readonly CheckoutItem[],
): Stripe.Checkout.SessionCreateParams.LineItem[] {
  return items.map((item) => ({
    quantity: item.quantity,
    price_data: {
      currency: "usd",
      unit_amount: item.unitPriceCents,
      tax_behavior: "exclusive",
      product_data: {
        name: item.productName,
        description: item.variantLabel,
        tax_code: item.stripeTaxCode,
        metadata: { variantId: String(item.variantId) },
      },
    },
  }));
}

/**
 * Shown above the Pay button (Stripe allows up to 1200 characters). The cancel hour comes from the
 * config. The 30 days for returns is the returns policy's number (src/lib/policies).
 */
export function checkoutSubmitMessage(): string {
  return `Changed your mind? You can cancel within ${cancelWindowText()} of ordering for a full refund. After that, unworn items with tags can be returned within 30 days for store credit.`;
}

export function buildSessionParams(input: {
  items: readonly CheckoutItem[];
  holdIds: readonly number[];
  baseUrl: string;
  /**
   * Which deployment created the session. Development and staging share one Stripe
   * sandbox, so every endpoint sees every session; the webhook only turns sessions
   * stamped with its own stage into orders.
   */
  stage: AppStage;
  /**
   * Signed-in shopper: their email is prefilled (and locked) in Stripe, and their
   * customer id is stored in the session metadata so the webhook can link the order.
   */
  customer?: { id: number; email: string };
  /** Epoch seconds "now"; injectable for tests. */
  nowSeconds?: number;
}): Stripe.Checkout.SessionCreateParams {
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  return {
    mode: "payment",
    // Immediate methods only: a delayed payment could complete after the 15 minute
    // stock hold lapsed. "card" includes the Apple Pay and Google Pay wallets.
    // (Stripe SDK v23 has no `payment_method_types` here; this is the equivalent filter.)
    allowed_payment_method_types: ["card"],
    line_items: buildLineItems(input.items),
    automatic_tax: { enabled: true },
    shipping_address_collection: { allowed_countries: ["US"] },
    shipping_options: buildShippingOptions(subtotalCents(input.items)),
    allow_promotion_codes: true,
    custom_text: { submit: { message: checkoutSubmitMessage() } },
    expires_at: now + STRIPE_MIN_SESSION_MINUTES * 60,
    success_url: `${input.baseUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${input.baseUrl}/checkout/cancel?session_id={CHECKOUT_SESSION_ID}`,
    metadata: {
      holdIds: input.holdIds.join(","),
      stage: input.stage,
      ...(input.customer ? { customerId: String(input.customer.id) } : {}),
    },
    ...(input.customer ? { customer_email: input.customer.email } : {}),
  };
}
