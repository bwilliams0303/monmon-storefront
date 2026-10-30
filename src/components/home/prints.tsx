import Link from "next/link";
import { ProductGrid } from "@/components/product-grid";
import { ProductImage } from "@/components/product-image";
import { formatPriceShort } from "@/lib/catalog/format";
import { SEASON_LABEL } from "@/lib/catalog/shop";
import type { PrintSummary, ProductCardData } from "@/lib/catalog/types";

const NUMBER_WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six"];

function headingFor(count: number) {
  const word = NUMBER_WORDS[count] ?? String(count);
  return `${word} ${count === 1 ? "print" : "prints"}, the whole family`;
}

function PrintCard({ print }: { print: PrintSummary }) {
  return (
    <article>
      <Link href={`/collections/all?print=${print.slug}`} className="block">
        <div className="photo-frame aspect-[4/5]">
          {print.image ? (
            <ProductImage
              image={print.image}
              alt=""
              sizes="(min-width: 1280px) 400px, (min-width: 640px) 33vw, 100vw"
            />
          ) : null}
        </div>
        <div className="mt-[18px] flex items-baseline justify-between gap-3">
          <h3 className="font-display text-[28px] font-medium leading-tight text-olive">{print.name}</h3>
          {print.fromCents !== null ? (
            <span className="shrink-0 text-small text-stone">From {formatPriceShort(print.fromCents)}</span>
          ) : null}
        </div>
      </Link>
      {print.audiences.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {print.audiences.map((a) => (
            <li key={a.slug}>
              <Link
                href={`/collections/${a.slug}?print=${print.slug}`}
                // The pseudo-element grows the touch target to 44px without growing the pill.
                className="tag relative after:absolute after:inset-x-0 after:-inset-y-2.5 after:content-['']"
              >
                {a.label}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}

export function Prints({
  prints,
  favorites,
}: {
  prints: PrintSummary[];
  /** Shown instead when no prints are set up yet, so the section is never empty. */
  favorites: ProductCardData[];
}) {
  if (prints.length === 0) {
    if (favorites.length === 0) return null;
    return (
      <section aria-labelledby="prints-heading" className="container-page pt-16 sm:pt-24">
        <div className="text-center">
          <p className="label-caps">Featured</p>
          <h2 id="prints-heading" className="heading-serif mt-2.5 text-[32px] sm:text-[40px]">
            Soft favorites
          </h2>
        </div>
        <div className="mt-11">
          <ProductGrid products={favorites} headingLevel="h3" />
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="prints-heading" className="container-page pt-16 sm:pt-24">
      <div className="text-center">
        <p className="label-caps">{SEASON_LABEL}</p>
        <h2 id="prints-heading" className="heading-serif mt-2.5 text-[32px] sm:text-[40px]">
          {headingFor(prints.length)}
        </h2>
        <p className="mx-auto mt-2.5 max-w-[520px] text-stone">
          Pick a print, then every size you need: baby through 5T, plus adult sizes.
        </p>
      </div>
      <div className="mt-11 grid grid-cols-1 gap-x-7 gap-y-12 md:grid-cols-3">
        {prints.map((print) => (
          <PrintCard key={print.slug} print={print} />
        ))}
      </div>
    </section>
  );
}
