import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { buildMatches, toListingProducts } from "@/components/catalog/listing";
import { ProductGrid } from "@/components/product-grid";
import { getListingDetails, getShopTaxonomy, searchProducts } from "@/lib/catalog/queries";
import { parseSearchQuery } from "@/lib/catalog/schemas";

export const metadata: Metadata = {
  title: "Search",
  robots: { index: false, follow: true },
};

export default async function SearchPage(props: PageProps<"/search">) {
  const q = parseSearchQuery(await props.searchParams);
  const searched = q.length >= 2;

  const cards = searched ? await searchProducts(q) : [];
  const [taxonomy, details] =
    cards.length > 0
      ? await Promise.all([getShopTaxonomy(), getListingDetails(cards.map((c) => c.id))])
      : [null, null];
  const products = taxonomy && details ? toListingProducts(cards, details, taxonomy) : [];
  const matches = taxonomy ? buildMatches(products, taxonomy) : undefined;

  return (
    <div className="container-page pb-24 sm:pb-28">
      <div className="pt-6">
        <Breadcrumbs items={[{ href: "/", label: "Home" }, { label: "Search" }]} />
      </div>
      <h1 className="heading-serif pt-8 text-[40px] leading-[1.05] sm:text-[52px]">Search</h1>

      <form action="/search" method="get" role="search" className="mt-6 max-w-xl">
        <label htmlFor="search-q" className="label-caps">
          Search the shop
        </label>
        <div className="mt-2 flex flex-wrap gap-3">
          <input
            id="search-q"
            name="q"
            type="search"
            defaultValue={q}
            maxLength={100}
            autoComplete="off"
            className="input min-w-0 flex-[1_1_240px]"
          />
          <button type="submit" className="btn-primary">
            Search
          </button>
        </div>
      </form>

      <div className="mt-10 border-t border-line pt-8">
        {searched ? (
          products.length > 0 ? (
            <>
              <p className="mb-8 break-words text-[13px] text-stone">
                {products.length} {products.length === 1 ? "result" : "results"} for &ldquo;{q}&rdquo;
              </p>
              <ProductGrid products={products} matches={matches} />
            </>
          ) : (
            <div>
              <p className="break-words text-moss">
                We couldn&rsquo;t find anything for &ldquo;{q}&rdquo;. Try a different word, or browse
                everything.
              </p>
              <Link href="/collections/all" className="link-caps mt-4 inline-block">
                Shop all
              </Link>
            </div>
          )
        ) : q.length === 1 ? (
          <p className="text-moss">Type at least two letters to search.</p>
        ) : (
          <div>
            <p className="text-moss">Looking for something? Search by product name or description.</p>
            <Link href="/collections/all" className="link-caps mt-4 inline-block">
              Shop all
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
