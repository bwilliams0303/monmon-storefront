import { formatPrice } from "@/lib/catalog/format";
import { isOnSale, type PricePoint } from "@/lib/catalog/price";

/**
 * A price. On sale it reads "$91.80 $108": what is charged first, in Christmas red, then the
 * original crossed out in Stone (owner, 2026-11-07). The hidden labels make a screen reader say
 * "Sale price $91.80, Original price $108" rather than two bare numbers. `from` puts "From " in
 * front, in the surrounding colour (a product whose sizes differ); only the price is red.
 * Christmas red and Stone both need a light surface (Warm White, Cream, Linen, Oat or Photo, see
 * contrast.test.ts); on the Olive home band the caller puts the line in a Warm White pill.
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
      <span className="text-christmas-red">
        <span className="sr-only">Sale price </span>
        {format(point.priceCents)}
      </span>{" "}
      <s className="text-stone decoration-1">
        <span className="sr-only">Original price </span>
        {format(point.compareAtCents!)}
      </s>
    </>
  );
}
