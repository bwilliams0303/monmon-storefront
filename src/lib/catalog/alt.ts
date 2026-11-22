/**
 * Alt text for a product photo. The description the owner typed in the admin wins; when it is
 * missing, or is clearly a filename ("IMG_2041.jpg"), say what the photo is from what we know:
 * the product name, the colour, and which photo of the set it is.
 */
export function describeImage(
  image: { alt: string; variantId: number | null; videoUrl?: string | null },
  context: {
    productName: string;
    /** The colour this photo shows, when it is tied to one. */
    color?: string;
    /** Zero-based position in the gallery and the gallery size, for the generic fallback. */
    position?: { index: number; total: number };
  },
): string {
  const video = Boolean(image.videoUrl);
  const stored = image.alt.trim();
  if (stored && !looksLikeFilename(stored) && stored !== context.productName) {
    return video ? `Video: ${stored}` : stored;
  }

  const base = context.color ? `${context.productName} in ${context.color}` : context.productName;
  const { position } = context;
  const text =
    position && position.total > 1
      ? `${base}, ${video ? "video" : "photo"} ${position.index + 1} of ${position.total}`
      : base;
  return video ? `Video: ${text}` : text;
}

/** "Photo", "Video", or "Photo or video" for a whole gallery, for button names like "Next photo". */
export function mediaNoun(items: { videoUrl?: string | null }[]): string {
  const videos = items.filter((i) => i.videoUrl).length;
  if (videos === 0) return "photo";
  return videos === items.length ? "video" : "photo or video";
}

/** "Photo 2 of 6" or "Video 2 of 6": which kind the current item is, and where it sits. */
export function positionLabel(items: { videoUrl?: string | null }[], index: number): string {
  return `${items[index]?.videoUrl ? "Video" : "Photo"} ${index + 1} of ${items.length}`;
}

/** "IMG_2041.jpg", "photo.PNG", "DSC01234", "image-1": names a camera or an export would make. */
export function looksLikeFilename(text: string): boolean {
  return (
    /\.(jpe?g|png|webp|avif|gif|heic)$/i.test(text) ||
    /^(img|dsc|dscn|dscf|pxl|image|photo|picture|screenshot)[\s_-]*\d+$/i.test(text)
  );
}
