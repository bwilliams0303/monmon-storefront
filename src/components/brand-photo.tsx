import Image from "next/image";
import { BRAND_PHOTOS, type BrandPhotoName } from "@/lib/brand-photos";
import { isIndexable } from "@/lib/stage";

/**
 * A fixed storefront photo spot (src/lib/brand-photos.ts). Fills its parent, so give the parent
 * a size or an aspect ratio and `position: relative` (or use className). Shows a calm empty
 * panel until the photo exists; outside production the panel also names the shot.
 */
export function BrandPhoto({
  name,
  sizes,
  priority = false,
  className = "",
  noteOnRight = false,
}: {
  name: BrandPhotoName;
  /** next/image sizes, e.g. "(min-width: 1024px) 50vw, 100vw". */
  sizes: string;
  priority?: boolean;
  className?: string;
  /** Dev/staging shot note only: sit in the right half from lg up, clear of text laid over the left. */
  noteOnRight?: boolean;
}) {
  const photo = BRAND_PHOTOS[name];
  if (photo.src) {
    return (
      <div className={`relative overflow-hidden bg-photo ${className}`}>
        <Image src={photo.src} alt={photo.alt} fill sizes={sizes} priority={priority} unoptimized className="object-cover" />
      </div>
    );
  }
  const showNote = !isIndexable(); // every stage but production
  return (
    <div className={`relative flex items-center justify-center overflow-hidden bg-photo p-6 ${className}`}>
      {showNote ? (
        <p
          className={`max-w-xs text-center text-[11px] uppercase leading-5 tracking-[0.14em] text-stone ${
            noteOnRight ? "sm:max-lg:self-start lg:ml-auto lg:w-1/2 lg:max-w-none" : ""
          }`}
        >
          Photo: {photo.note}
        </p>
      ) : null}
    </div>
  );
}
