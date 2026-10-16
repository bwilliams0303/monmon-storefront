import type { ProductMatch } from "@/components/product-grid";
import type { ListingDetails } from "@/lib/catalog/queries";
import type { ListingSearchParams, SortValue } from "@/lib/catalog/schemas";
import { AUDIENCES, PRINT_SLUGS } from "@/lib/catalog/shop";
import type { ProductCardData, ShopTaxonomy } from "@/lib/catalog/types";

// Pure helpers for the listing pages: join the card data with its extras, filter, sort and build
// the filter links. No database access here, so it is easy to test.

export type ListingProduct = ProductCardData & {
  /** The product description, shown as the card's one-line detail. */
  detail: string;
  sizes: string[];
  createdAt: number;
  /** Print and audience collection slugs the product is in. */
  prints: string[];
  audiences: string[];
};

export function toListingProducts(
  cards: ProductCardData[],
  details: ReadonlyMap<number, ListingDetails>,
  taxonomy: ShopTaxonomy,
): ListingProduct[] {
  return cards.map((card) => {
    const extra = details.get(card.id);
    return {
      ...card,
      detail: extra?.description ?? "",
      sizes: extra?.sizes ?? [],
      createdAt: extra?.createdAt.getTime() ?? 0,
      prints: taxonomy.productPrints.get(card.id) ?? [],
      audiences: taxonomy.productAudiences.get(card.id) ?? [],
    };
  });
}

/**
 * For each product, the other audiences that have a product in the same print, as links to that
 * audience's page filtered to the print. Products with no print or no other audience get none.
 */
export function buildMatches(
  productsToTag: { id: number; prints: string[]; audiences: string[] }[],
  taxonomy: ShopTaxonomy,
): Map<number, ProductMatch[]> {
  const audiencesByPrint = new Map<string, Set<string>>();
  for (const [productId, prints] of taxonomy.productPrints) {
    for (const audience of taxonomy.productAudiences.get(productId) ?? []) {
      for (const print of prints) {
        audiencesByPrint.set(print, (audiencesByPrint.get(print) ?? new Set()).add(audience));
      }
    }
  }

  const result = new Map<number, ProductMatch[]>();
  for (const product of productsToTag) {
    const matches: ProductMatch[] = [];
    for (const audience of AUDIENCES) {
      if (product.audiences.includes(audience.slug)) continue;
      const print = product.prints.find((p) => audiencesByPrint.get(p)?.has(audience.slug));
      if (!print) continue;
      const printName = taxonomy.collections.get(print)?.name ?? print;
      matches.push({
        label: audience.label,
        href: `/collections/${audience.slug}?print=${print}`,
        ariaLabel: `Shop ${audience.label} in ${printName}`,
      });
    }
    if (matches.length > 0) result.set(product.id, matches);
  }
  return result;
}

export type ListingView = {
  items: ListingProduct[];
  /** The listing's own options, built before filtering so choosing one never hides the others. */
  printOptions: { slug: string; name: string }[];
  audienceOptions: { slug: string; label: string }[];
  sizeOptions: string[];
  /** The params that took effect: unknown print, audience or size values drop back to "all". */
  active: ListingSearchParams;
};

function lowestPrice(product: ListingProduct): number {
  return product.prices.length > 0 ? Math.min(...product.prices) : Number.POSITIVE_INFINITY;
}

function sortProducts(items: ListingProduct[], sort: SortValue): ListingProduct[] {
  switch (sort) {
    case "newest":
      return [...items].sort((a, b) => b.createdAt - a.createdAt || b.id - a.id);
    case "price-asc":
      return [...items].sort((a, b) => lowestPrice(a) - lowestPrice(b));
    case "price-desc":
      return [...items].sort((a, b) => {
        const [pa, pb] = [lowestPrice(a), lowestPrice(b)];
        // Products without a price go last either way.
        if (pa === pb) return 0;
        if (pa === Number.POSITIVE_INFINITY) return 1;
        if (pb === Number.POSITIVE_INFINITY) return -1;
        return pb - pa;
      });
    default:
      return items; // featured: the order the query returned
  }
}

export function buildListingView(
  all: ListingProduct[],
  taxonomy: ShopTaxonomy,
  params: ListingSearchParams,
  { audienceFilter }: { audienceFilter: boolean },
): ListingView {
  const printOptions = PRINT_SLUGS.filter((slug) => all.some((p) => p.prints.includes(slug))).map(
    (slug) => ({ slug, name: taxonomy.collections.get(slug)?.name ?? slug }),
  );
  const audienceOptions = audienceFilter
    ? AUDIENCES.filter((a) => all.some((p) => p.audiences.includes(a.slug))).map((a) => ({
        slug: a.slug,
        label: a.label,
      }))
    : [];
  const sizeOptions = [...new Set(all.flatMap((p) => p.sizes))];

  const active: ListingSearchParams = {
    print: printOptions.find((o) => o.slug === params.print)?.slug,
    for: audienceOptions.find((o) => o.slug === params.for)?.slug,
    size: sizeOptions.find((s) => s === params.size),
    sort: params.sort,
  };

  const filtered = all.filter(
    (p) =>
      (!active.print || p.prints.includes(active.print)) &&
      (!active.for || p.audiences.includes(active.for)) &&
      (!active.size || p.sizes.includes(active.size)),
  );
  return {
    items: sortProducts(filtered, active.sort),
    printOptions,
    audienceOptions,
    sizeOptions,
    active,
  };
}

/** A listing URL with the given params; defaults ("All", "Featured") are left out. */
export function listingHref(basePath: string, params: Partial<ListingSearchParams>): string {
  const query = new URLSearchParams();
  if (params.print) query.set("print", params.print);
  if (params.for) query.set("for", params.for);
  if (params.size) query.set("size", params.size);
  if (params.sort && params.sort !== "featured") query.set("sort", params.sort);
  const text = query.toString();
  return text ? `${basePath}?${text}` : basePath;
}

export function itemsLabel(count: number): string {
  return `${count} ${count === 1 ? "item" : "items"}`;
}
