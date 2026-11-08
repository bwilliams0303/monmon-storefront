// What a shopper sees for a price. A variant is on sale when it has a compare-at ("original")
// price; priceCents is always what is charged. Pure (no server imports) so client components and
// tests can use it.

export type PricePoint = {
  /** What is charged. */
  priceCents: number;
  /** The original price shown crossed out, or null when the item is not on sale. */
  compareAtCents: number | null;
};

export function isOnSale(point: Pick<PricePoint, "compareAtCents">): boolean {
  return point.compareAtCents !== null;
}

/**
 * The cheapest point by charged price; when two tie, the one on sale (so its original shows). Null
 * for none. Returns just the two price fields, so a database row passed in doesn't leak its other
 * columns into whatever receives the result.
 */
export function lowestPoint(points: readonly PricePoint[]): PricePoint | null {
  let best: PricePoint | null = null;
  for (const point of points) {
    if (
      best === null ||
      point.priceCents < best.priceCents ||
      (point.priceCents === best.priceCents && isOnSale(point) && !isOnSale(best))
    ) {
      best = point;
    }
  }
  return best && { priceCents: best.priceCents, compareAtCents: best.compareAtCents };
}

/** True when the charged prices are not all the same (so the label says "From"). */
export function pricesDiffer(prices: readonly number[]): boolean {
  return prices.some((price) => price !== prices[0]);
}
