import { formatPrice } from "@/lib/catalog/format";
import { isOnSale, type PricePoint } from "@/lib/catalog/price";

/**
 * A price. On sale it reads "$108 $91.80": the original crossed out, then what is charged. The
 * `<s>` element and the hidden labels make a screen reader say "Original price $108, Sale price
 * $91.80" rather than two bare numbers. `from` puts "From " in front (a product whose sizes differ).
 * Keep any surrounding copy plain: no "only", "just" or "steal".
 */
export function Price({
  point,
  from = false,
  format = formatPrice,
}: {
  point: PricePoint;
  from?: boolean;
  format?: (cents: number) => string;
}) {
  const prefix = from ? "From " : "";
  if (!isOnSale(point)) {
    return (
      <>
        {prefix}
        {format(point.priceCents)}
      </>
    );
  }
  return (
    <>
      {prefix}
      <s className="decoration-1">
        <span className="sr-only">Original price </span>
        {format(point.compareAtCents!)}
      </s>{" "}
      <span className="sr-only">Sale price </span>
      {format(point.priceCents)}
    </>
  );
}
