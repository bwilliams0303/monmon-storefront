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
        className="group block"
      >
        <div className="relative aspect-4/5 overflow-hidden bg-cream-200">
          {product.image ? (
            <ProductImage
              image={product.image}
              sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"
              priority={priority}
              alt="" // the product name below names the link
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
          ) : null}
          {product.soldOut ? (
            <span className="absolute left-2 top-2 bg-cream-100 px-2 py-1 text-xs font-semibold text-ink-900">
              Sold out
            </span>
          ) : null}
        </div>
        <Heading className="mt-4 text-base font-semibold text-ink-900 group-hover:underline">
          {product.name}
        </Heading>
        {price ? <p className="mt-1 text-base text-ink-600">{price}</p> : null}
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
    return <p className="text-ink-600">No products found.</p>;
  }
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-12 sm:gap-x-6 sm:grid-cols-3 lg:grid-cols-4">
      {products.map((product, index) => (
        // The first row is above the fold on most screens.
        <ProductCard key={product.id} product={product} priority={index < 2} Heading={headingLevel} />
      ))}
    </ul>
  );
}
