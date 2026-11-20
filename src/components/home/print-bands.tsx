import Link from "next/link";
import type { PrintSummary, ProductCardData } from "@/lib/catalog/types";
import { PrintCarousel } from "./print-carousel";
import { Prints } from "./prints";

/** Night to morning: each band is lighter than the one before. After the last, the tone repeats. */
const TONES = [
  {
    band: "bg-olive text-on-olive",
    name: "text-on-olive",
    text: "text-on-olive-muted",
    cta: "btn-light",
    price: "text-on-olive-muted",
    // Christmas red and Stone do not read on Olive, so a sale price sits in a Warm White pill
    // (the same fill as the selected chip). A full price stays plain text on the band.
    salePrice: "inline-block rounded-full bg-warm-white px-4 py-1 text-stone",
    chip: "chip chip-on-olive",
    ring: "focus-visible:outline-on-olive",
  },
  {
    band: "bg-linen",
    name: "text-olive",
    text: "text-stone",
    cta: "btn-primary",
    price: "text-stone",
    salePrice: "text-stone",
    chip: "chip",
    ring: "",
  },
  {
    band: "bg-warm-white",
    name: "text-olive",
    text: "text-stone",
    cta: "btn-primary",
    price: "text-stone",
    salePrice: "text-stone",
    chip: "chip",
    ring: "",
  },
] as const;

/** Wait before a band's first photo change, so the bands do not all flip at the same moment. */
const STAGGER_MS = 1500;

function PrintBand({ print, index }: { print: PrintSummary; index: number }) {
  const tone = TONES[Math.min(index, TONES.length - 1)];
  const href = `/collections/all?print=${print.slug}`;

  return (
    <section
      aria-labelledby={`print-${print.slug}`}
      // overflow-x-clip: a print sliding out of its stack may reach past the page edge on a phone.
      className={`${tone.band} overflow-x-clip ${index > 2 ? "border-t border-line" : ""}`}
    >
      <PrintCarousel
        print={print}
        imageFirst={index % 2 === 1}
        chipClass={tone.chip}
        ringClass={tone.ring}
        priceClass={tone.price}
        salePriceClass={tone.salePrice}
        textClass={tone.text}
        ctaClass={tone.cta}
        stagger={(index % TONES.length) * STAGGER_MS}
        intro={
          <h2
            id={`print-${print.slug}`}
            // Words on the left: the heading is only as wide as its longest word, so a name that wraps
            // ("Pine &" / "Ornament") leaves no empty space between it and the photos.
            className={`font-display text-[clamp(3rem,1.2rem+6vw,7rem)] font-medium leading-[0.98] tracking-[-0.01em] ${tone.name} ${index % 2 === 1 ? "" : "lg:w-min"}`}
          >
            <Link href={href} className={tone.ring}>
              {print.name}
            </Link>
          </h2>
        }
      />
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
