import Link from "next/link";
import { priceLabel } from "@/lib/catalog/format";
import type { ProductCardData } from "@/lib/catalog/types";
import { ProductImage } from "./product-image";

function ProductCard({
  product,
  priority,
  Heading,
}: {
  product: ProductCardData;
  priority: boolean;
  Heading: "h2" | "h3";
}) {
  const price = priceLabel(product.prices);
  return (
    <li>
      <Link
        href={`/products/${product.slug}`}
        className="group block rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-neutral-900"
      >
        <div className="relative aspect-4/5 overflow-hidden rounded-md bg-neutral-100">
          {product.image ? (
            <ProductImage
              image={product.image}
              sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"
              priority={priority}
              alt="" // the product name below names the link
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
          ) : null}
          {product.soldOut ? (
            <span className="absolute left-2 top-2 rounded-full bg-neutral-900 px-2.5 py-1 text-xs font-medium text-white">
              Sold out
            </span>
          ) : null}
        </div>
        <Heading className="mt-3 text-sm font-medium text-neutral-900 group-hover:underline">
          {product.name}
        </Heading>
        {price ? <p className="mt-1 text-sm text-neutral-600">{price}</p> : null}
      </Link>
    </li>
  );
}

/** `headingLevel` is the level of each product name: h2 under a page h1, h3 under an h2 section. */
export function ProductGrid({
  products,
  headingLevel = "h2",
}: {
  products: ProductCardData[];
  headingLevel?: "h2" | "h3";
}) {
  if (products.length === 0) {
    return <p className="text-neutral-600">No products found.</p>;
  }
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-4">
      {products.map((product, index) => (
        // The first row is above the fold on most screens.
        <ProductCard key={product.id} product={product} priority={index < 2} Heading={headingLevel} />
      ))}
    </ul>
  );
}
