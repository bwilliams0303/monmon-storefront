/**
 * How the storefront groups the catalog, using the two kinds of collection managed at
 * /admin/collections:
 *
 * - Cuts (who it's for) are the fixed list below. The header, menus and shop filters are built
 *   from it, so a cut needs a code change; nobody can add or remove one in the admin.
 * - Prints (the fabric pattern) are every collection whose kind is "print". The owner adds one in
 *   the admin and the shop picks it up; they show in id order, so the oldest print comes first.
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

export type AudienceSlug = (typeof AUDIENCES)[number]["slug"];

export function audienceLabel(slug: string): string | null {
  return AUDIENCES.find((a) => a.slug === slug)?.label ?? null;
}
