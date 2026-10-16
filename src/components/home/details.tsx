import { BrandPhoto } from "@/components/brand-photo";
import type { BrandPhotoName } from "@/lib/brand-photos";

const DETAILS: { name: BrandPhotoName; caption: string }[] = [
  { name: "detailCollar", caption: "A scalloped collar for her and the girls." },
  { name: "detailFabric", caption: "Silky-soft, and gentle on little ones." },
  { name: "detailRomper", caption: "Zip rompers for the littlest ones." },
];

export function Details() {
  return (
    <section aria-labelledby="details-heading" className="container-page pt-16 sm:pt-28">
      <h2 id="details-heading" className="heading-serif text-center text-[32px] sm:text-4xl">
        In the details
      </h2>
      <ul className="mt-9 grid grid-cols-1 gap-5 sm:grid-cols-3">
        {DETAILS.map(({ name, caption }) => (
          <li key={name}>
            <figure>
              <BrandPhoto
                name={name}
                sizes="(min-width: 1280px) 400px, (min-width: 640px) 33vw, 100vw"
                className="aspect-square"
              />
              <figcaption className="mt-3 text-small text-stone">{caption}</figcaption>
            </figure>
          </li>
        ))}
      </ul>
    </section>
  );
}
