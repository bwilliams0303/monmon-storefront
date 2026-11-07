// The free dog bandana offer (owner's rules): buy two full pajama sets and one dog bandana is free.
//
// - A "set" is anything in a cut (Women, Men, Kids, Baby) that is not Dog; a "bandana" is anything in
//   the Dog cut. Two of one set count as two sets: the count is units, not lines.
// - One free bandana per order, however many sets there are. Two bandanas alone earn nothing.
// - With several bandanas in the cart the free one is the highest-priced unit, the kindest to the customer.
//
// Pure (no database, no server-only), and the one place the rules live: the cart page, stock holds,
// the Stripe session and the payment webhook all call it, always with prices read from the database.

export type BandanaRole = "set" | "bandana" | "other";

/** The cut whose products are bandanas. */
export const BANDANA_CUT_SLUG = "dog";

/** Full sets that earn the free bandana. */
export const FREE_BANDANA_SETS_NEEDED = 2;

/** Label on the free unit, in the cart, on Stripe's page and on the order. */
export const FREE_BANDANA_LABEL = "Free with two sets";

/**
 * Every word the store says about the offer, in one place so the offer is easy to change or remove.
 * `line` is the quiet line on set product pages; `how` is the note on the Dog page.
 */
export const FREE_BANDANA_COPY = {
  line: "Buy two sets, and a dog bandana is on us.",
  how: "Add two sets to your cart, then choose your bandana print there. One free bandana per order.",
  /** Cart hint when there is exactly one set. */
  oneMoreSet: "Add one more set for a free dog bandana.",
  /** Cart invitation when the cart qualifies and has no bandana yet. */
  earned: "You've earned a free dog bandana.",
  choosePrint: "Choose your print.",
} as const;

/** What a product is for the offer, from the slugs of the cuts it belongs to. */
export function roleFromCutSlugs(cutSlugs: readonly string[]): BandanaRole {
  if (cutSlugs.includes(BANDANA_CUT_SLUG)) return "bandana";
  return cutSlugs.length > 0 ? "set" : "other";
}

/** One line as the rules see it. `quantity` is the units that can really be bought (stock counted). */
export type RuleLine = {
  role: BandanaRole;
  /** What one unit costs (cents). */
  unitPriceCents: number;
  quantity: number;
};

/** Units of full sets, counting only sets that are paid for (a $0 "set" never counts). */
export function setUnits(lines: readonly RuleLine[]): number {
  return lines.reduce(
    (sum, line) => (line.role === "set" && line.unitPriceCents > 0 ? sum + Math.max(0, line.quantity) : sum),
    0,
  );
}

/** True when the sets in the cart earn a free bandana. */
export function earnsFreeBandana(lines: readonly RuleLine[]): boolean {
  return setUnits(lines) >= FREE_BANDANA_SETS_NEEDED;
}

/**
 * The index of the line that has the free unit: the highest-priced bandana (the first one when
 * prices tie), or null when the sets don't earn one or there is no bandana to give away.
 */
export function freeBandanaIndex(lines: readonly RuleLine[]): number | null {
  if (!earnsFreeBandana(lines)) return null;
  let best: number | null = null;
  lines.forEach((line, index) => {
    if (line.role !== "bandana" || line.quantity < 1 || line.unitPriceCents <= 0) return;
    if (best === null || line.unitPriceCents > lines[best].unitPriceCents) best = index;
  });
  return best;
}

/**
 * Splits the free unit off its line, for Stripe: a $0 line of one unit (marked `free`), then the
 * same variant at its regular price for whatever is left. Other lines pass through unchanged.
 * Holds are taken before this, on the whole lines, so a variant's quantity is the same either way.
 */
export function splitFreeBandana<T extends RuleLine>(lines: readonly T[]): (T & { free?: true })[] {
  const index = freeBandanaIndex(lines);
  if (index === null) return [...lines];
  return lines.flatMap((line, i): (T & { free?: true })[] => {
    if (i !== index) return [line];
    const free = { ...line, unitPriceCents: 0, quantity: 1, free: true as const };
    return line.quantity > 1 ? [free, { ...line, quantity: line.quantity - 1 }] : [free];
  });
}

/**
 * The webhook's check on what Stripe charged. `lines` are the CHARGED lines (unit price as charged,
 * role from the database). Returns the index of the one $0 line that is a legitimate free bandana, or
 * null when there is none: a $0 line on anything but a bandana, more than one free unit, or a free
 * unit without two paid sets all return null, and the caller flags those lines.
 */
export function legitimateFreeUnitIndex(lines: readonly RuleLine[]): number | null {
  const zero = lines.flatMap((line, index) => (line.unitPriceCents === 0 ? [index] : []));
  if (zero.length !== 1) return null;
  const line = lines[zero[0]];
  if (line.role !== "bandana" || line.quantity !== 1) return null;
  return earnsFreeBandana(lines) ? zero[0] : null;
}

/**
 * True for an order line that is the free bandana. Nothing else is ever charged $0 (the webhook flags
 * any other), so the price alone marks it: no extra column on the order.
 */
export function isFreeBandanaLine(line: { unitPriceCents: number }): boolean {
  return line.unitPriceCents === 0;
}

/** Units that can really be bought: the quantity asked for, capped at what is available. */
export function eligibleQuantity(quantity: number, available: number): number {
  return Math.max(0, Math.min(quantity, available));
}

/** The description Stripe shows under the free line. */
export function freeLineDescription(variantLabel: string): string {
  return `${variantLabel} (${FREE_BANDANA_LABEL.toLowerCase()})`;
}

/** The variant label without the free-line note, which is only for Stripe's page (see freeLineDescription). */
export function plainVariantLabel(description: string): string {
  const note = ` (${FREE_BANDANA_LABEL.toLowerCase()})`;
  return description.endsWith(note) ? description.slice(0, -note.length) : description;
}
