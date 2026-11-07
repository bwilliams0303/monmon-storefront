/**
 * How the storefront groups the catalog, using the two kinds of collection managed at
 * /admin/collections:
 *
 * - Cuts (who it's for) are the fixed list below. The header, menus and shop filters are built
 *   from it, so a cut needs a code change; nobody can add or remove one in the admin.
 * - Prints (the fabric pattern) are every collection whose kind is "print". The owner adds one in
 *   the admin and the shop picks it up. The ones in `PRINT_ORDER` come first, in that order; any
 *   other print follows, oldest first (by id).
 *
 * A product belongs to one cut and one print. A print or cut with no active products is simply
 * left off the pages, so a missing collection never shows an empty section.
 */

/** Who it's for, in header order. Each has its own page at /collections/<slug>. */
export const AUDIENCES = [
  { slug: "women", label: "Women" },
  { slug: "men", label: "Men" },
  { slug: "kids", label: "Kids" },
  { slug: "baby", label: "Baby" },
  { slug: "dog", label: "Dog" },
] as const;

/** The prints the owner wants shown first (home bands, shop filter chips), in this order. */
export const PRINT_ORDER: readonly string[] = ["pine-and-ornament", "alpine-deer", "blossom"];

/** Puts the `PRINT_ORDER` slugs first, in that order. The rest keep the order they came in (id order). */
export function orderPrints<T extends { slug: string }>(prints: readonly T[]): T[] {
  const rank = (slug: string) => {
    const i = PRINT_ORDER.indexOf(slug);
    return i === -1 ? PRINT_ORDER.length : i;
  };
  return prints
    .map((print, i) => ({ print, i }))
    .sort((a, b) => rank(a.print.slug) - rank(b.print.slug) || a.i - b.i)
    .map((x) => x.print);
}

export type AudienceSlug = (typeof AUDIENCES)[number]["slug"];

export function audienceLabel(slug: string): string | null {
  return AUDIENCES.find((a) => a.slug === slug)?.label ?? null;
}
