import { formatPrice } from "@/lib/catalog/format";
import { STORE_CONFIG } from "@/lib/store-config";

/** The part of an applied code that changes the items total. Exactly one field is set. */
export type DiscountAmount = { percentOff: number | null; amountOffCents: number | null };

/**
 * What the items cost after a discount code, before tax and shipping. Mirrors how Stripe applies a
 * coupon to the line items on the Checkout page:
 * - percent off is taken from each line total and rounded to the nearest cent (halves round up),
 *   then summed;
 * - amount off is spread across the lines, so the most it can take off is the whole items total.
 * Stripe does not publish its rounding rule; this is the standard per-line half-up rounding.
 * It can only differ from Stripe by a cent or two.
 *
 * TAX IS NOT INCLUDED, on purpose. Stripe Tax works out tax only after the shopper types an address
 * on Stripe's page, which is after we have to fix the shipping options when creating the session.
 * Using the before-tax total is the stricter rule (tax only ever adds to the total), and the
 * shipping and terms pages say the same.
 */
export function itemsTotalAfterDiscount(
  lineTotalsCents: readonly number[],
  discount?: DiscountAmount | null,
): number {
  const subtotal = lineTotalsCents.reduce((sum, cents) => sum + cents, 0);
  if (!discount) return subtotal;
  if (discount.percentOff !== null) {
    const off = lineTotalsCents.reduce((sum, cents) => sum + Math.round((cents * discount.percentOff!) / 100), 0);
    return subtotal - Math.min(off, subtotal);
  }
  return subtotal - Math.min(discount.amountOffCents ?? 0, subtotal);
}

/**
 * Free standard shipping when the items total, already after any discount code and before tax,
 * is at or above the threshold. Express is always charged. The one rule behind Stripe's shipping
 * price, the cart's message and the cart page.
 */
export function qualifiesForFreeShipping(itemsTotalCents: number): boolean {
  return itemsTotalCents >= STORE_CONFIG.freeShippingThresholdCents;
}

/**
 * The cart's free-standard-shipping line. `itemsTotalCents` is already after the discount; with a code
 * applied the wording says the threshold counts after discounts, so a shopper whose code took them
 * under it understands why.
 */
export function freeShippingMessage(itemsTotalCents: number, hasDiscount: boolean): string {
  const threshold = STORE_CONFIG.freeShippingThresholdCents;
  if (qualifiesForFreeShipping(itemsTotalCents)) return "Your order qualifies for free standard shipping.";
  const away = formatPrice(threshold - itemsTotalCents);
  return hasDiscount
    ? `Free standard shipping starts at ${formatPrice(threshold)} after discounts. You're ${away} away.`
    : `Add ${away} more for free standard shipping.`;
}
