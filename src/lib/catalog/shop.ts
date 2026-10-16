/**
 * How the storefront groups the catalog. Both lists are collection slugs, managed like any other
 * collection at /admin/collections: put a product in one audience collection (who it's for) and
 * one print collection (which print it is).
 *
 * Prints change each season (three at a time, per the style guide). To swap one, create its
 * collection in the admin and change PRINT_SLUGS below. A print or audience with no active
 * products is simply left off the pages, so a missing collection never shows an empty section.
 */

/** Who it's for, in header order. Each has its own page at /collections/<slug>. */
export const AUDIENCES = [
  { slug: "women", label: "Women" },
  { slug: "men", label: "Men" },
  { slug: "kids", label: "Kids" },
  { slug: "baby", label: "Baby" },
] as const;

export type AudienceSlug = (typeof AUDIENCES)[number]["slug"];

/** This season's prints, in the order the home page shows them. */
export const PRINT_SLUGS = ["blossom", "alpine-deer", "pine-and-ornament"] as const;

export function audienceLabel(slug: string): string | null {
  return AUDIENCES.find((a) => a.slug === slug)?.label ?? null;
}

/** The small label over the home page hero and the prints section. Change it with the season. */
export const SEASON_LABEL = "The holiday collection";
