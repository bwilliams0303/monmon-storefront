import type Stripe from "stripe";
import type { AppStage } from "@/lib/stage";
import { freeLineDescription } from "@/lib/cart/free-bandana";
import { BUSINESS_FACTS } from "@/lib/policies/business-facts";
import { cancelWindowText } from "@/lib/orders/cancel-window";
import { itemsTotalAfterCode, type DiscountTerms } from "@/lib/discounts/sale";
import { qualifiesForFreeShipping } from "@/lib/checkout/free-shipping";
import { christmasShippingNotice } from "@/lib/holiday-shipping";
import type { ShippingService } from "@/lib/shipping/service";
import { STORE_CONFIG, STRIPE_MIN_SESSION_MINUTES } from "@/lib/store-config";
import {
  FLAG_ON,
  LINE_METADATA,
  SESSION_METADATA,
  SHIPPING_RATE_METADATA,
} from "./stripe-metadata.ts";

/** Stripe's product tax code for shipping charges. */
export const STRIPE_SHIPPING_TAX_CODE = "txcd_92010001";

/** One cart line as read from the database (never from the client). */
export type CheckoutItem = {
  variantId: number;
  productName: string;
  /** e.g. "Black / M" */
  variantLabel: string;
  unitPriceCents: number;
  /** The variant is on sale (it has an original price); discount codes skip it (see discounts/sale.ts). */
  onSale: boolean;
  quantity: number;
  stripeTaxCode: string;
  /**
   * The one free unit of the free bandana (see cart/free-bandana.ts): a $0 line of quantity 1. The
   * same variant's remaining units are a separate line at the regular price.
   */
  free?: boolean;
};

/** The cart as discount codes see it. The free bandana is left out: there is nothing to take off it. */
export function discountLinesOf(items: readonly CheckoutItem[]) {
  return items
    .filter((item) => !item.free)
    .map((item) => ({ totalCents: item.unitPriceCents * item.quantity, onSale: item.onSale }));
}

export function subtotalCents(items: readonly CheckoutItem[]): number {
  return items.reduce((sum, item) => sum + item.unitPriceCents * item.quantity, 0);
}

type ShippingOption = Stripe.Checkout.SessionCreateParams.ShippingOption;

/**
 * Stripe's delivery estimate is shown next to each option. It counts business days from the
 * purchase, so it includes our 2 to 3 business days of packing: standard 2 to 5 in transit
 * becomes 4 to 8, express 1 to 3 becomes 3 to 6. Keep these in step with the shipping policy.
 */
const DELIVERY_ESTIMATE_BUSINESS_DAYS = {
  standard: { minimum: 4, maximum: 8 },
  express: { minimum: 3, maximum: 6 },
} as const;

function shippingOption(service: ShippingService, displayName: string, amountCents: number): ShippingOption {
  const days = DELIVERY_ESTIMATE_BUSINESS_DAYS[service];
  return {
    shipping_rate_data: {
      type: "fixed_amount",
      display_name: displayName,
      fixed_amount: { amount: amountCents, currency: "usd" },
      tax_behavior: "exclusive",
      tax_code: STRIPE_SHIPPING_TAX_CODE,
      delivery_estimate: {
        minimum: { unit: "business_day", value: days.minimum },
        maximum: { unit: "business_day", value: days.maximum },
      },
      // The webhook reads this back (through the expanded shipping rate) to save the order's service.
      metadata: { [SHIPPING_RATE_METADATA.service]: service },
    },
  };
}

/**
 * Two options, standard first. Standard is free when the items total reaches the threshold,
 * otherwise the flat rate; express is always its flat rate. The total passed in is AFTER any
 * discount code and BEFORE tax (see itemsTotalAfterDiscount for why tax can't be counted), and the
 * cart page shows the same rule. Both are flat prices because Stripe needs the options before the
 * shopper types an address; the label service is matched when the label is bought.
 */
export function buildShippingOptions(itemsTotalAfterDiscountCents: number): ShippingOption[] {
  const free = qualifiesForFreeShipping(itemsTotalAfterDiscountCents);
  return [
    free
      ? shippingOption("standard", "Free standard shipping", 0)
      : shippingOption("standard", "Standard shipping", STORE_CONFIG.shippingFlatRateCents),
    shippingOption("express", "Express shipping", STORE_CONFIG.expressShippingRateCents),
  ];
}

/** Shown above the shipping address on Stripe's page while the Christmas dates apply. */
export function checkoutShippingAddressText(now: Date = new Date()): string | null {
  return christmasShippingNotice(now);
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
        description: item.free ? freeLineDescription(item.variantLabel) : item.variantLabel,
        tax_code: item.stripeTaxCode,
        // The webhook copies onSale onto the order's lines, so a return knows which lines the discount covered.
        // freeBandana marks the $0 line, so the webhook can tell it from a line that was charged nothing by mistake.
        metadata: {
          [LINE_METADATA.variantId]: String(item.variantId),
          ...(item.onSale ? { [LINE_METADATA.onSale]: FLAG_ON } : {}),
          ...(item.free ? { [LINE_METADATA.freeBandana]: FLAG_ON } : {}),
        },
      },
    },
  }));
}

/**
 * Shown above the Pay button (Stripe allows up to 1200 characters, and renders Markdown links).
 * The first line is the agreement: we use `custom_text.submit` rather than Stripe's own
 * terms-of-service checkbox, which needs a Terms URL set in the Stripe dashboard. The links are
 * absolute because they open from Stripe's domain. The cancel hour comes from the config and the
 * return window from the policy facts, so this text matches the policy pages.
 */
export function checkoutSubmitMessage(baseUrl: string): string {
  return [
    `By paying, you agree to our [Terms](${baseUrl}/policies/terms) and our [Returns & refunds policy](${baseUrl}/policies/returns).`,
    `Changed your mind? You can cancel within ${cancelWindowText()} of ordering for a full refund. After that, unworn items with tags can be returned within ${BUSINESS_FACTS.returnWindowDays} days for store credit.`,
  ].join("\n\n");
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
  /**
   * The discount code the shopper applied in the cart, already checked by validateDiscountCode.
   * Passed as `discounts`, not `allow_promotion_codes` (Stripe allows only one of the two): the
   * Stripe page has no code box, so every code goes through our checks first. Its value also
   * decides free shipping, which is counted after the discount.
   *
   * A code that leaves out sale items cannot be a Stripe promotion code (it would take money off
   * every line), so startCheckout makes a one-off coupon for the exact amount and passes its id as
   * `couponId`; our discount code's id then rides in the session metadata for the webhook.
   * Stripe spreads a coupon's amount across all the lines, which is fine for tax: it only moves a
   * few cents of tax between lines, never the total.
   */
  discount?: DiscountTerms & { id: number; promotionCodeId: string; couponId?: string };
  /** Epoch seconds "now"; injectable for tests. */
  nowSeconds?: number;
}): Stripe.Checkout.SessionCreateParams {
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const shippingNote = checkoutShippingAddressText(new Date(now * 1000));
  return {
    mode: "payment",
    // Immediate methods only: a delayed payment could complete after the 15 minute
    // stock hold lapsed. "card" includes the Apple Pay and Google Pay wallets.
    // (Stripe SDK v23 has no `payment_method_types` here; this is the equivalent filter.)
    allowed_payment_method_types: ["card"],
    line_items: buildLineItems(input.items),
    automatic_tax: { enabled: true },
    shipping_address_collection: { allowed_countries: ["US"] },
    shipping_options: buildShippingOptions(itemsTotalAfterCode(discountLinesOf(input.items), input.discount)),
    ...(input.discount
      ? {
          discounts: [
            input.discount.couponId
              ? { coupon: input.discount.couponId }
              : { promotion_code: input.discount.promotionCodeId },
          ],
        }
      : {}),
    custom_text: {
      submit: { message: checkoutSubmitMessage(input.baseUrl) },
      ...(shippingNote ? { shipping_address: { message: shippingNote } } : {}),
    },
    expires_at: now + STRIPE_MIN_SESSION_MINUTES * 60,
    success_url: `${input.baseUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${input.baseUrl}/checkout/cancel?session_id={CHECKOUT_SESSION_ID}`,
    metadata: {
      [SESSION_METADATA.holdIds]: input.holdIds.join(","),
      [SESSION_METADATA.stage]: input.stage,
      ...(input.customer ? { [SESSION_METADATA.customerId]: String(input.customer.id) } : {}),
      ...(input.discount?.couponId
        ? { [SESSION_METADATA.discountCodeId]: String(input.discount.id) }
        : {}),
    },
    ...(input.customer ? { customer_email: input.customer.email } : {}),
  };
}
