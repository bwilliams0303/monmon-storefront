import Link from "next/link";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { HolidayShippingNote } from "@/components/holiday-shipping-note";
import { ProductGrid } from "@/components/product-grid";
import { SORT_OPTIONS, type ListingSearchParams } from "@/lib/catalog/schemas";
import type { ShopTaxonomy } from "@/lib/catalog/types";
import { MenuDisclosure } from "./menu-disclosure";
import {
  buildListingView,
  buildMatches,
  itemsLabel,
  listingHref,
  type ListingProduct,
} from "./listing";

/**
 * The shared product listing page: breadcrumb, title row, filter row (print chips, optional
 * audience chips, Size and Sort menus) and the grid. Filtering and sorting happen on the server
 * from the URL, so every control is a plain link. `children` render below the grid.
 */
export function CatalogListing({
  title,
  intro,
  basePath,
  products,
  taxonomy,
  params,
  audienceFilter = false,
  note,
  children,
}: {
  title: string;
  intro?: string | null;
  /** The page's own path, e.g. "/collections/women"; filter links are built from it. */
  basePath: string;
  /** Every product in the listing, before filtering. */
  products: ListingProduct[];
  taxonomy: ShopTaxonomy;
  params: ListingSearchParams;
  /** Offer Women/Men/Kids/Baby chips (Shop all). */
  audienceFilter?: boolean;
  /** Shown under the intro (e.g. an offer that applies to this page). */
  note?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const view = buildListingView(products, taxonomy, params, { audienceFilter });
  const { active } = view;
  const matches = buildMatches(view.items, taxonomy);
  const showPrints = view.printOptions.length >= 2;
  const filtered = Boolean(active.print || active.for || active.size);

  return (
    <div className="pb-24 sm:pb-28">
      <div className="container-page">
        <div className="pt-6">
          <Breadcrumbs items={[{ href: "/", label: "Home" }, { label: title }]} />
        </div>

        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pt-8">
          <div className="min-w-0 flex-1 basis-80">
            <h1 className="heading-serif text-[40px] leading-[1.05] sm:text-[52px]">{title}</h1>
            {intro ? <p className="mt-3 max-w-xl text-stone">{intro}</p> : null}
            {note}
            <HolidayShippingNote />
          </div>
          <p className="text-[13px] text-stone">{itemsLabel(view.items.length)}</p>
        </div>

        <div className="mt-7 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-y border-line py-3.5">
          <div role="group" aria-label="Filter products" className="flex flex-wrap gap-2">
            {showPrints ? (
              <>
                <Link
                  href={listingHref(basePath, { ...active, print: undefined })}
                  aria-current={active.print ? undefined : "true"}
                  className="chip"
                >
                  All
                </Link>
                {view.printOptions.map((print) => (
                  <Link
                    key={print.slug}
                    href={listingHref(basePath, { ...active, print: print.slug })}
                    aria-current={active.print === print.slug ? "true" : undefined}
                    className="chip"
                  >
                    {print.name}
                  </Link>
                ))}
              </>
            ) : null}
            {showPrints && view.audienceOptions.length > 1 ? (
              // Decorative. A hairline between prints and audiences; on phones it is a line break instead.
              <span aria-hidden="true" className="mx-1 w-px self-stretch bg-line-strong max-sm:m-0 max-sm:h-0 max-sm:w-full max-sm:self-auto" />
            ) : null}
            {view.audienceOptions.length > 1
              ? view.audienceOptions.map((audience) => {
                  const on = active.for === audience.slug;
                  return (
                    <Link
                      key={audience.slug}
                      href={listingHref(basePath, { ...active, for: on ? undefined : audience.slug })}
                      aria-current={on ? "true" : undefined}
                      className="chip"
                    >
                      {audience.label}
                    </Link>
                  );
                })
              : null}
          </div>

          <div className="flex gap-5">
            {view.sizeOptions.length > 0 ? (
              <MenuDisclosure
                label={active.size ? `Size: ${active.size}` : "Size"}
                options={[
                  {
                    label: "All sizes",
                    href: listingHref(basePath, { ...active, size: undefined }),
                    current: !active.size,
                  },
                  ...view.sizeOptions.map((size) => ({
                    label: size,
                    href: listingHref(basePath, { ...active, size }),
                    current: active.size === size,
                  })),
                ]}
              />
            ) : null}
            <MenuDisclosure
              label={`Sort: ${SORT_OPTIONS.find((o) => o.value === active.sort)?.label}`}
              options={SORT_OPTIONS.map((option) => ({
                label: option.label,
                href: listingHref(basePath, { ...active, sort: option.value }),
                current: active.sort === option.value,
              }))}
            />
          </div>
        </div>

        <div className="pt-10">
          {view.items.length > 0 ? (
            <ProductGrid products={view.items} matches={matches} />
          ) : (
            <div className="py-12">
              <p className="text-moss">
                {filtered ? "Nothing matches those filters." : "Nothing here yet."}
              </p>
              <Link
                href={filtered ? basePath : "/collections/all"}
                className="link-caps mt-4 inline-block"
              >
                {filtered ? "Clear filters" : "Shop all"}
              </Link>
            </div>
          )}
        </div>
      </div>
      {children}
    </div>
  );
}
