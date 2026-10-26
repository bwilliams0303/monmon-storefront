const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** 2800 -> "$28.00" */
export function formatPrice(cents: number): string {
  return usd.format(cents / 100);
}

/** Browsing price, plain per the style guide: 6800 -> "$68", 2850 -> "$28.50". Cart and checkout keep cents. */
export function formatPriceShort(cents: number): string {
  return formatPrice(cents).replace(/\.00$/, "");
}

/** 2800 -> "28.00" (schema.org offer price) */
export function centsToDecimal(cents: number): string {
  return (cents / 100).toFixed(2);
}

/** "$28.00", or "From $28.00" when prices differ. Null when there are no prices. */
export function priceLabel(
  prices: readonly number[],
  format: (cents: number) => string = formatPrice,
): string | null {
  if (prices.length === 0) return null;
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  return min === max ? format(min) : `From ${format(min)}`;
}

/** Collapses whitespace and truncates to `max` characters on a word boundary. */
export function metaDescription(text: string, max = 160): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max / 2 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}
