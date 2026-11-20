import Link from "next/link";
import { formatPriceShort } from "@/lib/catalog/format";
import { pricesDiffer } from "@/lib/catalog/price";
import { Price } from "./price";
import type { ProductCardData } from "@/lib/catalog/types";
import { ProductImage } from "./product-image";

/** A card's product plus an optional one-line detail (its description, cut to one line by CSS). */
export type GridProduct = ProductCardData & { detail?: string };

/** "Also in" tag: another audience that has the same print as this product. */
export type ProductMatch = { label: string; href: string; ariaLabel: string };

function ProductCard({
  product,
  matches,
  priority,
  Heading,
}: {
  product: GridProduct;
  matches: ProductMatch[];
  priority: boolean;
  Heading: "h2" | "h3";
}) {
  return (
    <li className="min-w-0">
      <Link href={`/products/${product.slug}`} className="group block">
        <div className="relative aspect-4/5 overflow-hidden bg-photo">
          {product.image ? (
            <ProductImage
              image={product.image}
              sizes="(min-width: 1280px) 400px, (min-width: 1024px) 33vw, 50vw"
              priority={priority}
              alt="" // the product name below names the link
              className="h-full w-full object-cover transition-transform duration-(--motion-settle) motion-safe:group-hover:scale-[1.02]"
            />
          ) : null}
          {product.soldOut ? (
            <span className="badge absolute left-3 top-3 sm:left-4 sm:top-4">Sold out</span>
          ) : null}
        </div>
        <div className="mt-4 flex flex-wrap items-baseline justify-between gap-x-3">
          <Heading className="font-display text-[24px] font-medium leading-tight text-olive group-hover:underline sm:text-[30px]">
            {product.name}
          </Heading>
          {product.lowest ? (
            <span className="shrink-0 text-[15px] text-stone">
              <Price point={product.lowest} from={pricesDiffer(product.prices)} format={formatPriceShort} />
            </span>
          ) : null}
        </div>
        {product.detail ? (
          <p className="mt-1 truncate text-sm text-stone">{product.detail}</p>
        ) : null}
      </Link>
      {matches.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-label text-stone">
          <span>Also in</span>
          {matches.map((match) => (
            <Link
              key={match.href}
              href={match.href}
              aria-label={match.ariaLabel}
              // The pill is small; the pseudo-element stretches the tap target toward 44px.
              className="tag relative hover:border-olive after:absolute after:-inset-y-2.5 after:inset-x-0 after:content-['']"
            >
              {match.label}
            </Link>
          ))}
        </div>
      ) : null}
    </li>
  );
}

/**
 * `headingLevel` is the level of each product name: h2 under a page h1, h3 under an h2 section.
 * `matches` maps a product id to its "Also in" tags (see buildMatches in components/catalog).
 */
export function ProductGrid({
  products,
  headingLevel = "h2",
  matches,
}: {
  products: GridProduct[];
  headingLevel?: "h2" | "h3";
  matches?: ReadonlyMap<number, ProductMatch[]>;
}) {
  if (products.length === 0) {
    return <p className="text-stone">No products found.</p>;
  }
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-12 sm:gap-x-8 lg:grid-cols-3">
      {products.map((product, index) => (
        // The first row is above the fold on most screens.
        <ProductCard
          key={product.id}
          product={product}
          matches={matches?.get(product.id) ?? []}
          priority={index < 2}
          Heading={headingLevel}
        />
      ))}
    </ul>
  );
}
