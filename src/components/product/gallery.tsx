"use client";

import { useRef, useState } from "react";
import { ProductImage } from "@/components/product-image";
import type { CatalogImage } from "@/lib/catalog/types";

/**
 * Desktop: the first photo large, the rest in a 2-up grid below it. Phones: one swipeable row
 * that snaps to each photo, with a position count and dots underneath. Same markup for both.
 * Give it a `key` that changes with the color so the row scrolls back to the start.
 */
export function ProductGallery({ images }: { images: CatalogImage[] }) {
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
                className="h-full w-full object-cover"
              />
            </div>
          </li>
        ))}
      </ul>
      {many ? (
        <div className="mt-4 flex items-center justify-between lg:hidden">
          <p className="label-caps">
            {active + 1} / {images.length}
          </p>
          <div className="flex gap-1.5" aria-hidden="true">
            {images.map((image, index) => (
              <span
                key={image.id}
                className={`h-1.5 w-1.5 rounded-full ${index === active ? "bg-olive" : "bg-line-strong"}`}
              />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
