import Link from "next/link";
import { ProductImage } from "@/components/product-image";
import { Price } from "@/components/price";
import { formatPriceShort } from "@/lib/catalog/format";
import type { PrintSummary, ProductCardData } from "@/lib/catalog/types";
import { Prints } from "./prints";

/** Night to morning: each band is lighter than the one before. After the last, the tone repeats. */
const TONES = [
  {
    band: "bg-olive text-on-olive",
    name: "text-on-olive",
    price: "text-on-olive-muted",
    chip: "chip chip-on-olive",
    ring: "focus-visible:outline-on-olive",
  },
  { band: "bg-linen", name: "text-olive", price: "text-stone", chip: "chip", ring: "" },
  { band: "bg-warm-white", name: "text-olive", price: "text-stone", chip: "chip", ring: "" },
] as const;

function PrintBand({ print, index }: { print: PrintSummary; index: number }) {
  const tone = TONES[Math.min(index, TONES.length - 1)];
  const href = `/collections/all?print=${print.slug}`;
  const imageFirst = index % 2 === 1;

  return (
    <section
      aria-labelledby={`print-${print.slug}`}
      className={`${tone.band} ${index > 2 ? "border-t border-line" : ""}`}
    >
      <div className="container-page grid items-center gap-10 py-16 lg:grid-cols-2 lg:gap-20 lg:py-24">
        <div className={imageFirst ? "lg:order-2" : ""}>
          <h2
            id={`print-${print.slug}`}
            className={`font-display text-[clamp(3rem,1.2rem+6vw,7rem)] font-medium leading-[0.98] tracking-[-0.01em] ${tone.name}`}
          >
            <Link href={href} className={tone.ring}>
              {print.name}
            </Link>
          </h2>
          {print.from ? (
            <p className={`mt-4 text-lead ${tone.price}`}>
              <Price point={print.from} from format={formatPriceShort} />
            </p>
          ) : null}
          {print.audiences.length > 0 ? (
            <ul aria-label={`${print.name} comes in`} className="mt-8 flex flex-wrap gap-2.5">
              {print.audiences.map((a) => (
                <li key={a.slug}>
                  <Link href={`/collections/${a.slug}?print=${print.slug}`} className={`${tone.chip} ${tone.ring}`}>
                    {a.label}
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <Link
          href={href}
          tabIndex={-1}
          aria-hidden="true"
          className={`photo-frame block aspect-[4/5] lg:aspect-square ${imageFirst ? "lg:order-1" : ""}`}
        >
          {print.image ? (
            <ProductImage image={print.image} alt="" sizes="(min-width: 1280px) 600px, (min-width: 1024px) 45vw, 100vw" />
          ) : null}
        </Link>
      </div>
    </section>
  );
}

export function PrintBands({
  prints,
  favorites,
}: {
  prints: PrintSummary[];
  /** Shown instead when no prints are set up yet, so the section is never empty. */
  favorites: ProductCardData[];
}) {
  if (prints.length === 0) {
    return (
      <div className="pb-16 sm:pb-24">
        <Prints prints={prints} favorites={favorites} />
      </div>
    );
  }
  return (
    <>
      {prints.map((print, i) => (
        <PrintBand key={print.slug} print={print} index={i} />
      ))}
    </>
  );
}
