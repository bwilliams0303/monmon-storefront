import { z } from "zod";

/** Route params and search params come from the client: validate before use. */
export const slugSchema = z
  .string()
  .max(200)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

/** Returns the slug, or null when it is malformed (treat as not found). */
export function parseSlug(value: string): string | null {
  const result = slugSchema.safeParse(value);
  return result.success ? result.data : null;
}

const option = z.string().trim().min(1).max(100).optional().catch(undefined);

export const productSearchParamsSchema = z.object({
  color: option,
  size: option,
});

export type ProductSearchParams = z.infer<typeof productSearchParamsSchema>;

export const SORT_OPTIONS = [
  { value: "featured", label: "Featured" },
  { value: "newest", label: "Newest" },
  { value: "price-asc", label: "Price: low to high" },
  { value: "price-desc", label: "Price: high to low" },
] as const;

export type SortValue = (typeof SORT_OPTIONS)[number]["value"];

const sortValues = SORT_OPTIONS.map((o) => o.value) as [SortValue, ...SortValue[]];

/** Listing filters: print, for and size are checked against the listing's own options by the page. */
export const listingSearchParamsSchema = z.object({
  print: slugSchema.optional().catch(undefined),
  for: slugSchema.optional().catch(undefined),
  size: option,
  sort: z.enum(sortValues).catch("featured"),
});

export type ListingSearchParams = z.infer<typeof listingSearchParamsSchema>;

/** Invalid or repeated params are dropped; an unknown sort falls back to "featured". */
export function parseListingSearchParams(raw: unknown): ListingSearchParams {
  return listingSearchParamsSchema.parse(
    typeof raw === "object" && raw !== null ? raw : {},
  );
}

const searchQuerySchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
});

/** The shopper's search text ("" when absent or invalid). */
export function parseSearchQuery(raw: unknown): string {
  return (
    searchQuerySchema.parse(typeof raw === "object" && raw !== null ? raw : {}).q ?? ""
  );
}

/** Invalid or repeated params are dropped rather than failing the page. */
export function parseProductSearchParams(raw: unknown): ProductSearchParams {
  return productSearchParamsSchema.parse(
    typeof raw === "object" && raw !== null ? raw : {},
  );
}
