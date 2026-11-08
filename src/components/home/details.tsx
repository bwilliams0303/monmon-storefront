import Link from "next/link";
import { BrandPhoto } from "@/components/brand-photo";
import type { BrandPhotoName } from "@/lib/brand-photos";
import { ScrollRegion } from "./scroll-region";

// Each card goes to its own part of the /details page.
const DETAILS: { name: BrandPhotoName; href: string; caption: string }[] = [
  { name: "detailCollar", href: "/details#collar", caption: "A scalloped collar for her and the girls." },
  { name: "detailFabric", href: "/details#fabric", caption: "Viscose from bamboo, smooth with a fluid drape." },
  { name: "detailRomper", href: "/details#romper", caption: "Zip rompers for the littlest ones." },
];

/** After the print bands: three close-ups, in the same large display type as the print names. */
export function Details() {
  return (
    <section aria-labelledby="details-heading" className="container-page border-t border-line pb-16 pt-16 sm:pb-28 sm:pt-28">
      <h2
        id="details-heading"
        className="heading-serif text-[clamp(3rem,1.2rem+6vw,7rem)] leading-[0.98] tracking-[-0.01em]"
      >
        In the details
      </h2>
      {/* Phones: one swipeable row with the next photo peeking. From sm up: three across. */}
      <ScrollRegion
        label="Details, scroll sideways"
        className="-mx-4 mt-10 max-sm:snap-x max-sm:snap-mandatory max-sm:overflow-x-auto max-sm:overscroll-x-contain max-sm:scroll-px-4 max-sm:px-4 sm:mx-0 sm:mt-16"
      >
        <ul className="flex gap-4 sm:grid sm:grid-cols-3 sm:gap-8">
          {DETAILS.map(({ name, href, caption }) => (
            <li key={name} className="w-[78%] shrink-0 snap-start sm:w-auto sm:shrink">
              <Link href={href} className="group block">
                <figure>
                  <BrandPhoto
                    name={name}
                    sizes="(min-width: 1280px) 400px, (min-width: 640px) 33vw, 78vw"
                    className="aspect-square"
                  />
                  <figcaption className="mt-4 text-body text-stone group-hover:text-olive sm:text-lead">
                    {caption}
                  </figcaption>
                </figure>
              </Link>
            </li>
          ))}
        </ul>
      </ScrollRegion>
    </section>
  );
}
