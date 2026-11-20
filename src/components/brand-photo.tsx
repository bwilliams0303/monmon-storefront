import { brandPhotos, brandPhotoNote, brandPhotoSrc, brandPhotoSrcSet, type BrandPhotoName } from "@/lib/brand-photos";
import { isIndexable } from "@/lib/stage";

/**
 * A fixed storefront photo spot (src/lib/brand-photos.ts). Fills its parent, so give the parent
 * a size or an aspect ratio and `position: relative` (or use className). Shows the slot's first
 * photo, or `index` for a later one in a stack. Shows a calm empty panel until the photo exists;
 * outside production the panel also names the shot.
 */
export function BrandPhoto({
  name,
  index = 0,
  sizes,
  priority = false,
  className = "",
  noteOnRight = false,
}: {
  name: BrandPhotoName;
  /** Which photo of the slot's stack; the first by default. */
  index?: number;
  /** The img `sizes` attribute, e.g. "(min-width: 1024px) 50vw, 100vw". */
  sizes: string;
  priority?: boolean;
  className?: string;
  /** Dev/staging shot note only: sit in the right half from lg up, clear of text laid over the left. */
  noteOnRight?: boolean;
}) {
  const photo = brandPhotos(name)[index];
  if (photo) {
    return (
      <div className={`relative overflow-hidden bg-photo ${className}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- files are already resized WebP; next/image would re-optimize them */}
        <img
          src={brandPhotoSrc(photo)}
          srcSet={brandPhotoSrcSet(photo)}
          sizes={sizes}
          width={photo.width}
          height={photo.height}
          alt={photo.alt}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"}
          decoding={priority ? "sync" : "async"}
          style={photo.focus ? { objectPosition: photo.focus } : undefined}
          className="absolute inset-0 h-full w-full object-cover"
        />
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
          Photo: {brandPhotoNote(name)}
        </p>
      ) : null}
    </div>
  );
}
