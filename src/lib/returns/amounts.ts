// How much a return is worth. Pure (no DB, no server imports) so the admin form can show the
// same number the server will charge, and so the rounding rules can be tested to death.
//
// The idea: what the customer paid for an item is its price, minus its share of the order's
// discount (none for a sale item the code skipped), plus its share of the order's tax. Shipping is never part of it, unless an admin
// asks for it on a card refund for our own mistake.
//
// Every share is handed out in whole cents with the "largest remainder" method, so the shares of
// ALL the items on an order add up to exactly the discount and the item tax of that order. A
// line with several units is split between its units the same way, and units are always returned
// in the same order (first units first). So however an order is returned (all at once, one unit
// at a time, over several returns), the amounts add up to exactly what was paid for those items,
// never a cent more.

export class ReturnAmountError extends Error {}

export type AmountOrder = {
  /** Total discount on the order (cents). */
  discountCents: number;
  /** Original shipping charge, before tax (cents). */
  shippingCents: number;
  /** Total sales tax on the order, which may include tax on the shipping (cents). */
  taxCents: number;
  /** What the customer paid in all (cents). */
  totalCents: number;
};

export type AmountLine = {
  id: number;
  unitPriceCents: number;
  quantity: number;
  /** Units of this line already in an earlier return. */
  alreadyReturned: number;
  /**
   * False for a sale item on an order whose code skipped sale items: the order's discount is not
   * shared with it, so returning it gives back its full price. Absent means true.
   */
  discountApplies?: boolean;
};

export type ReturnAmountInput = {
  order: AmountOrder;
  /** Every line of the order, not just the ones being returned. */
  lines: readonly AmountLine[];
  /** The lines and units being returned now. */
  selection: readonly { orderItemId: number; quantity: number }[];
  /** Also pay back the original shipping (card refunds for our own mistakes). */
  refundShipping?: boolean;
  /** An earlier return already paid back the shipping, so it cannot be paid again. */
  shippingAlreadyRefunded?: boolean;
  /** Credits plus card refunds already given for this order (cents). */
  alreadyPaidBackCents: number;
};

export type ReturnAmounts = {
  /** Price of the returned units, before discount and tax (cents). */
  itemCents: number;
  /** Their share of the order's discount (cents, a positive number to subtract). */
  discountCents: number;
  /** Their share of the item tax, plus the tax on the shipping when shipping is paid back (cents). */
  taxCents: number;
  /** Original shipping paid back, before tax (cents). */
  shippingCents: number;
  /** item - discount + tax + shipping, never more than is left to give back on the order (cents). */
  totalCents: number;
  /** True when the total had to be lowered to stay within what is left on the order. */
  capped: boolean;
};

/**
 * Splits `total` cents between `weights` in proportion, in whole cents, so the parts always add
 * up to exactly `total` (largest remainder; ties go to the earlier entry).
 */
export function allocate(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (total === 0 || sum === 0) return weights.map(() => 0);
  const parts = weights.map((w) => Math.floor((total * w) / sum));
  const order = weights
    .map((w, index) => ({ index, remainder: (total * w) % sum }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  let left = total - parts.reduce((a, b) => a + b, 0);
  for (const { index } of order) {
    if (left === 0) break;
    parts[index] += 1;
    left -= 1;
  }
  return parts;
}

/** `total` cents split evenly between `units` units; the first units get the odd cents. */
function splitUnits(total: number, units: number): number[] {
  const base = Math.floor(total / units);
  const extra = total % units;
  return Array.from({ length: units }, (_, i) => base + (i < extra ? 1 : 0));
}

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

/** Units of a line that can still be returned. */
export function returnableQuantity(line: Pick<AmountLine, "quantity" | "alreadyReturned">): number {
  return Math.max(0, line.quantity - line.alreadyReturned);
}

/** The value of the chosen units. Throws a ReturnAmountError for a selection that cannot be returned. */
export function computeReturnAmounts(input: ReturnAmountInput): ReturnAmounts {
  const { order } = input;
  const lines = [...input.lines].sort((a, b) => a.id - b.id);

  const chosen = new Map<number, number>();
  for (const { orderItemId, quantity } of input.selection) {
    if (!Number.isInteger(quantity) || quantity < 1) throw new ReturnAmountError("Choose a whole number of items.");
    chosen.set(orderItemId, (chosen.get(orderItemId) ?? 0) + quantity);
  }
  if (chosen.size === 0) throw new ReturnAmountError("Choose at least one item.");
  for (const [id, quantity] of chosen) {
    const line = lines.find((l) => l.id === id);
    if (!line) throw new ReturnAmountError("One of the items is not part of this order.");
    if (quantity > returnableQuantity(line)) {
      throw new ReturnAmountError("You chose more of an item than can still be returned.");
    }
  }

  // 1. The order's discount, shared between the lines it covered by what each line cost.
  const lineTotals = lines.map((l) => l.unitPriceCents * l.quantity);
  const discountShares = allocate(
    order.discountCents,
    lineTotals.map((total, i) => (lines[i].discountApplies === false ? 0 : total)),
  );
  const netTotals = lineTotals.map((total, i) => total - discountShares[i]);

  // 2. The order's tax covers the items AND the shipping. We only know the total, so the part that
  // belongs to the items is the tax in proportion to what was taxed: (items after discount) against
  // (items after discount + shipping). That assumes the shipping was taxed at the same rate as the
  // items. If the shipping was not taxed, the items get a little less than their true share: never more.
  const itemsNet = sum(netTotals);
  const taxBase = itemsNet + order.shippingCents;
  const itemsTax = taxBase === 0 ? 0 : Math.min(order.taxCents, Math.round((order.taxCents * itemsNet) / taxBase));
  const taxShares = allocate(itemsTax, netTotals);
  const shippingTax = order.taxCents - itemsTax;

  // 3. Add up the units being returned: the first unit returned from a line is unit number
  // `alreadyReturned` of that line.
  let itemCents = 0;
  let discountCents = 0;
  let taxCents = 0;
  lines.forEach((line, i) => {
    const count = chosen.get(line.id);
    if (!count) return;
    const from = line.alreadyReturned;
    itemCents += line.unitPriceCents * count;
    discountCents += sum(splitUnits(discountShares[i], line.quantity).slice(from, from + count));
    taxCents += sum(splitUnits(taxShares[i], line.quantity).slice(from, from + count));
  });

  let shippingCents = 0;
  if (input.refundShipping && !input.shippingAlreadyRefunded) {
    shippingCents = order.shippingCents;
    taxCents += shippingTax;
  }

  // 4. Never give back more than is left of what the customer paid.
  const left = Math.max(0, order.totalCents - input.alreadyPaidBackCents);
  let totalCents = itemCents - discountCents + taxCents + shippingCents;
  let capped = false;
  if (totalCents > left) {
    capped = true;
    let excess = totalCents - left;
    const cutTax = Math.min(excess, taxCents);
    taxCents -= cutTax;
    excess -= cutTax;
    const cutShipping = Math.min(excess, shippingCents);
    shippingCents -= cutShipping;
    excess -= cutShipping;
    itemCents -= excess;
    totalCents = left;
  }

  return { itemCents, discountCents, taxCents, shippingCents, totalCents, capped };
}

export type ReturnBlockedReason = "not_shipped" | "refunded_in_full";

/**
 * Every reason a return cannot be recorded on this order right now (empty when it can). All the
 * callers share this one rule; each keeps its own wording and picks the reason it reports first
 * (the admin screen reports "refunded_in_full" first, the server "not_shipped" first), and the
 * return-LABEL check only cares about "not_shipped".
 */
export function returnBlockedReasons(order: {
  fulfillmentStatus: string;
  paymentStatus: string;
}): ReturnBlockedReason[] {
  const reasons: ReturnBlockedReason[] = [];
  if (order.fulfillmentStatus !== "shipped") reasons.push("not_shipped");
  if (order.paymentStatus === "refunded") reasons.push("refunded_in_full");
  return reasons;
}
