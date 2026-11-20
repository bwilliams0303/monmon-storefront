import Link from "next/link";
import { ProductImage } from "@/components/product-image";
import { Price } from "@/components/price";
import { formatPriceShort } from "@/lib/catalog/format";
import { pricesDiffer } from "@/lib/catalog/price";
import type { ProductCardData } from "@/lib/catalog/types";

const MAX_ROWS = 4;

/**
 * The rest of this print, in a compact list inside the purchase column: the brand's promise is a
 * matching set, so it sits right under Add to cart. Renders nothing when there are no others.
 */
export function FamilySet({ products }: { products: ProductCardData[] }) {
  if (products.length === 0) return null;
  return (
    <section aria-labelledby="set-heading" className="mt-10">
      <h2 id="set-heading" className="heading-serif text-[32px] leading-none">
        Complete the family set
      </h2>
      <ul className="mt-4 divide-y divide-line border-b border-t border-b-line border-t-olive">
        {products.slice(0, MAX_ROWS).map((product) => {
          return (
            <li key={product.id}>
              <Link
                href={`/products/${product.slug}`}
                className="group flex min-h-11 items-center gap-4 py-3"
              >
                <div className="photo-frame aspect-[4/5] w-18 shrink-0">
                  {product.image ? (
                    <ProductImage
                      image={product.image}
                      sizes="72px"
                      alt="" // the name beside it names the link
                      className="h-full w-full object-cover"
                    />
                  ) : null}
                </div>
                <span className="min-w-0 flex-1 font-display text-[24px] font-medium leading-tight text-olive group-hover:underline">
                  {product.name}
                </span>
                {product.lowest ? (
                  <span className="shrink-0 text-small text-stone">
                    <Price point={product.lowest} from={pricesDiffer(product.prices)} format={formatPriceShort} />
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
