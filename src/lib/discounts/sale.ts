// How discount codes treat sale items. Every code reaches every item, sale items included (owner,
// 2026-11-20: the earlier "no codes on sale items" rule was "a bad anti-consumer rule"). That rule
// is kept behind CODES_SKIP_SALE_ITEMS, switched off, because orders placed while it was on (a
// one-off coupon that left sale lines out) still need the same sums for returns.
//
// Pure (no database, no server-only), so the cart page, checkout and tests share one set of sums.
import { itemsTotalAfterDiscount, type DiscountAmount } from "@/lib/checkout/free-shipping";

/** Shown when a code is tried on a cart where every item is already on sale. */
export const DISCOUNT_SALE_MESSAGE = "Discount codes don't apply to items already on sale.";

/** One cart line, as far as discounts care. */
export type DiscountLine = { totalCents: number; onSale: boolean };

/** What a code is worth and which kind it is (a store-credit code reaches sale items too). */
export type DiscountTerms = DiscountAmount & { kind: string };

/**
 * The old rule: codes (other than store credit) leave sale items out. Off since 2026-11-20 (owner).
 * With it off, a code reaches every line, no cart is refused for being all sale, and checkout uses the
 * plain Stripe promotion code (no one-off coupon), exactly as before 2026-11-07.
 */
export const CODES_SKIP_SALE_ITEMS = false;

/** True when this kind of code leaves sale items out (never, while CODES_SKIP_SALE_ITEMS is off). */
export function skipsSaleItems(kind: string): boolean {
  return CODES_SKIP_SALE_ITEMS && kind !== "store_credit";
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
