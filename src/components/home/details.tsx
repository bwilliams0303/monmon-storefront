import { BrandPhoto } from "@/components/brand-photo";
import type { BrandPhotoName } from "@/lib/brand-photos";
import { ScrollRegion } from "./scroll-region";

const DETAILS: { name: BrandPhotoName; caption: string }[] = [
  { name: "detailCollar", caption: "A scalloped collar for her and the girls." },
  { name: "detailFabric", caption: "Smooth, with a fluid drape." },
  { name: "detailRomper", caption: "Zip rompers for the littlest ones." },
];

export function Details() {
  return (
    <section aria-labelledby="details-heading" className="container-page pt-16 sm:pt-28">
      <h2 id="details-heading" className="heading-serif text-center text-[32px] sm:text-4xl">
        In the details
      </h2>
      {/* Phones: one swipeable row with the next photo peeking. From sm up: three across. */}
      <ScrollRegion
        label="Details, scroll sideways"
        className="-mx-4 mt-9 max-sm:snap-x max-sm:snap-mandatory max-sm:overflow-x-auto max-sm:overscroll-x-contain max-sm:scroll-px-4 max-sm:px-4 sm:mx-0"
      >
        <ul className="flex gap-4 sm:grid sm:grid-cols-3 sm:gap-5">
          {DETAILS.map(({ name, caption }) => (
            <li key={name} className="w-[78%] shrink-0 snap-start sm:w-auto sm:shrink">
              <figure>
                <BrandPhoto
                  name={name}
                  sizes="(min-width: 1280px) 400px, (min-width: 640px) 33vw, 78vw"
                  className="aspect-square"
                />
                <figcaption className="mt-3 text-small text-stone">{caption}</figcaption>
              </figure>
            </li>
          ))}
        </ul>
      </ScrollRegion>
    </section>
  );
}
