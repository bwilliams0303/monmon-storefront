import { formatPrice } from "@/lib/catalog/format";
import type { DiscountKind } from "@/lib/db/schema";

/** Shown when a store-credit code is worth more than the items; matches what issueLeftoverCredit does. */
export const CREDIT_LEFTOVER_NOTE =
  "The rest stays as store credit; we'll email you a new code for it after you check out.";

/** Shown with a code that leaves some sale items in the cart out. */
export const SALE_ITEMS_LEFT_OUT_NOTE = "It doesn't apply to the items already on sale.";

/**
 * What the cart shows for an applied code. A percent code is shown as is. An amount-off code only
 * takes off the items (never shipping), so the amount shown is capped at the items subtotal, and a
 * note says the rest comes back as a new store-credit code. `subtotalCents` is what the code
 * reaches (sale items left out); `saleItemsLeftOut` adds a note saying so.
 */
export function discountDisplay(
  discount: { percentOff: number | null; amountOffCents: number | null },
  subtotalCents: number,
  { kind, saleItemsLeftOut = false }: { kind: DiscountKind; saleItemsLeftOut?: boolean },
): { worth: string; note: string | null } {
  const leftOut = saleItemsLeftOut ? SALE_ITEMS_LEFT_OUT_NOTE : null;
  if (discount.percentOff !== null) return { worth: `${discount.percentOff}% off`, note: leftOut };
  const codeCents = discount.amountOffCents ?? 0;
  const shownCents = Math.min(codeCents, Math.max(0, subtotalCents));
  return {
    worth: `${formatPrice(shownCents)} off`,
    note: kind === "store_credit" && codeCents > shownCents ? CREDIT_LEFTOVER_NOTE : leftOut,
  };
}
