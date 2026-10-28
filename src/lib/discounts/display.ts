import { formatPrice } from "@/lib/catalog/format";

/** Shown when a store-credit code is worth more than the items; matches what issueLeftoverCredit does. */
export const CREDIT_LEFTOVER_NOTE =
  "The rest stays as store credit; we'll email you a new code for it after you check out.";

/**
 * What the cart shows for an applied code. A percent code is shown as is. An amount-off code only
 * takes off the items (never shipping), so the amount shown is capped at the items subtotal, and a
 * note says the rest comes back as a new store-credit code.
 */
export function discountDisplay(
  discount: { percentOff: number | null; amountOffCents: number | null },
  subtotalCents: number,
): { worth: string; note: string | null } {
  if (discount.percentOff !== null) return { worth: `${discount.percentOff}% off`, note: null };
  const codeCents = discount.amountOffCents ?? 0;
  const shownCents = Math.min(codeCents, Math.max(0, subtotalCents));
  return {
    worth: `${formatPrice(shownCents)} off`,
    note: codeCents > shownCents ? CREDIT_LEFTOVER_NOTE : null,
  };
}
