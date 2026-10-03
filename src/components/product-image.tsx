import type { CatalogImage } from "@/lib/catalog/types";

type Props = {
  image: CatalogImage;
  /** Responsive `sizes` attribute describing how wide the image renders. */
  sizes: string;
  /** Above-the-fold image: load eagerly with high fetch priority. */
  priority?: boolean;
  className?: string;
  /** Overrides the stored alt text; pass "" when adjacent text already names the product. */
  alt?: string;
};

/**
 * Renders one of our pre-sized WebP files (400/800/1600) with srcset and
 * intrinsic width/height so the browser reserves space (no layout shift).
 */
export function ProductImage({ image, sizes, priority = false, className, alt }: Props) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- files are already resized WebP at 400/800/1600; next/image would re-optimize them
    <img
      src={image.url800}
      srcSet={`${image.url400} 400w, ${image.url800} 800w, ${image.url1600} 1600w`}
      sizes={sizes}
      width={image.width}
      height={image.height}
      alt={alt ?? image.alt}
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : "auto"}
      decoding={priority ? "sync" : "async"}
      className={className}
    />
  );
}
