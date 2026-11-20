import { BrandPhoto } from "@/components/brand-photo";
import { PhotoStack, type StackItem } from "@/components/stack/photo-stack";
import { brandPhotos, brandPhotoSrc, brandPhotoSrcSet, type BrandPhotoName } from "@/lib/brand-photos";

/**
 * A PhotoStack of every photo in one brand photo slot (the owner's own photos), for content pages.
 * With no photos in the slot it falls back to the slot's placeholder frame.
 */
export function BrandPhotoStack({
  slot,
  label,
  stagger,
  ringClass,
  className = "",
}: {
  slot: BrandPhotoName;
  label: string;
  stagger?: number;
  ringClass?: string;
  className?: string;
}) {
  const items: StackItem[] = brandPhotos(slot).map((photo) => ({
    key: `${slot}-${photo.index}`,
    src: brandPhotoSrc(photo),
    srcSet: brandPhotoSrcSet(photo),
    width: photo.width,
    height: photo.height,
    alt: photo.alt,
    focus: photo.focus,
  }));

  if (items.length === 0) {
    return <BrandPhoto name={slot} sizes="(min-width: 640px) 26rem, 100vw" className={`aspect-[4/5] ${className}`} />;
  }
  return <PhotoStack items={items} label={label} stagger={stagger} ringClass={ringClass} className={className} />;
}
