"use client";

import { useRef, useState } from "react";
import { ProductImage } from "@/components/product-image";
import { describeImage } from "@/lib/catalog/alt";
import type { CatalogImage, CatalogVariant } from "@/lib/catalog/types";

/**
 * Desktop: the first photo large, the rest in a 2-up grid below it. Phones: one swipeable row
 * that snaps to each photo, with a position count and dots underneath. Same markup for both.
 * Previous and next buttons (phones) scroll the row, so it works without a touch screen.
 * Give it a `key` that changes with the color so the row scrolls back to the start.
 */
export function ProductGallery({
  images,
  productName,
  variants,
}: {
  images: CatalogImage[];
  productName: string;
  /** To tell which color a photo shows, for photos with no description of their own. */
  variants: CatalogVariant[];
}) {
  const trackRef = useRef<HTMLUListElement>(null);
  const [active, setActive] = useState(0);
  const many = images.length > 1;

  function handleScroll() {
    const track = trackRef.current;
    if (!track) return;
    let best = 0;
    let bestDistance = Infinity;
    Array.from(track.children).forEach((child, index) => {
      const distance = Math.abs((child as HTMLElement).offsetLeft - track.scrollLeft);
      if (distance < bestDistance) {
        best = index;
        bestDistance = distance;
      }
    });
    setActive(best);
  }

  function goTo(index: number) {
    const track = trackRef.current;
    const target = track?.children[Math.max(0, Math.min(images.length - 1, index))] as HTMLElement | undefined;
    if (!track || !target) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    track.scrollTo({ left: target.offsetLeft, behavior: calm ? "auto" : "smooth" });
  }

  if (images.length === 0) {
    return <div className="photo-frame aspect-4/5" aria-hidden="true" />;
  }

  return (
    <div>
      <ul
        ref={trackRef}
        onScroll={many ? handleScroll : undefined}
        aria-label="Product images"
        className="relative flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain [scrollbar-width:none] lg:grid lg:grid-cols-2 lg:gap-4 lg:overflow-visible [&::-webkit-scrollbar]:hidden"
      >
        {images.map((image, index) => (
          <li
            key={image.id}
            className={`shrink-0 snap-start lg:w-auto ${many ? "w-[86%]" : "w-full"} ${
              index === 0 ? "lg:col-span-2" : ""
            }`}
          >
            <div className="aspect-4/5 overflow-hidden bg-photo">
              <ProductImage
                image={image}
                sizes={
                  index === 0
                    ? "(min-width: 1024px) 58vw, 86vw"
                    : "(min-width: 1024px) 29vw, 86vw"
                }
                priority={index === 0}
                alt={describeImage(image, {
                  productName,
                  color: variants.find((v) => v.id === image.variantId)?.color,
                  position: { index, total: images.length },
                })}
                className="h-full w-full object-cover"
              />
            </div>
          </li>
        ))}
      </ul>
      {many ? (
        <div className="mt-4 flex items-center justify-between lg:hidden">
          <p className="label-caps" aria-live="polite">
            Photo {active + 1} of {images.length}
          </p>
          <div className="flex gap-1.5" aria-hidden="true">
            {images.map((image, index) => (
              <span
                key={image.id}
                className={`h-1.5 w-1.5 rounded-full ${index === active ? "bg-olive" : "bg-sage"}`}
              />
            ))}
          </div>
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => {
                if (active > 0) goTo(active - 1);
              }}
              // aria-disabled, not disabled: pressing Next onto the last photo must not drop focus.
              aria-disabled={active === 0}
              aria-label="Previous photo"
              className="flex h-11 w-11 items-center justify-center text-moss aria-disabled:opacity-40"
            >
              <span aria-hidden="true">&#8592;</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (active < images.length - 1) goTo(active + 1);
              }}
              aria-disabled={active === images.length - 1}
              aria-label="Next photo"
              className="flex h-11 w-11 items-center justify-center text-moss aria-disabled:opacity-40"
            >
              <span aria-hidden="true">&#8594;</span>
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
