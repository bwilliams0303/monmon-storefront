// How discount codes treat sale items (owner's rule): "No codes on sale items." A cart with both
// kinds of item can still use a code, but the code only reaches the items that are NOT on sale.
// Store-credit codes are the exception: that is money already owed to a customer from a return,
// so it keeps working on the whole cart.
//
// Pure (no database, no server-only), so the cart page, checkout and tests share one set of sums.
import { itemsTotalAfterDiscount, type DiscountAmount } from "@/lib/checkout/free-shipping";

/** Shown when a code is tried on a cart where every item is already on sale. */
export const DISCOUNT_SALE_MESSAGE = "Discount codes don't apply to items already on sale.";

/** One cart line, as far as discounts care. */
export type DiscountLine = { totalCents: number; onSale: boolean };

/** What a code is worth and which kind it is (a store-credit code reaches sale items too). */
export type DiscountTerms = DiscountAmount & { kind: string };

/** True when this kind of code leaves sale items out. */
export function skipsSaleItems(kind: string): boolean {
  return kind !== "store_credit";
}

/** The lines a code reaches: every line for store credit, otherwise only the ones not on sale. */
export function reachedLines<T extends Pick<DiscountLine, "onSale">>(lines: readonly T[], kind: string): T[] {
  return skipsSaleItems(kind) ? lines.filter((line) => !line.onSale) : [...lines];
}

/** True when the cart has items but the code would reach none of them (an all-sale cart). */
export function codeReachesNothing(lines: readonly DiscountLine[], kind: string): boolean {
  return lines.length > 0 && reachedLines(lines, kind).length === 0;
}

/**
 * True when the code reaches only some of the lines. Stripe's promotion code takes the discount off
 * every line, so such a cart needs a one-off coupon for the exact amount instead.
 */
export function reachesSomeLines(lines: readonly DiscountLine[], kind: string): boolean {
  return skipsSaleItems(kind) && lines.some((line) => line.onSale);
}

/**
 * The cents a code takes off: a percent of the reached lines (each line rounded like Stripe does),
 * or the fixed amount, never more than the reached lines cost.
 */
export function discountOffCents(lines: readonly DiscountLine[], terms: DiscountTerms): number {
  const reached = reachedLines(lines, terms.kind).map((line) => line.totalCents);
  const reachedTotal = reached.reduce((sum, cents) => sum + cents, 0);
  return reachedTotal - itemsTotalAfterDiscount(reached, terms);
}

/** The items total after the code, before tax and shipping. Free shipping is counted on this. */
export function itemsTotalAfterCode(lines: readonly DiscountLine[], terms?: DiscountTerms | null): number {
  const total = lines.reduce((sum, line) => sum + line.totalCents, 0);
  return terms ? total - discountOffCents(lines, terms) : total;
}
