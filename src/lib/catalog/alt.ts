/**
 * Alt text for a product photo. The description the owner typed in the admin wins; when it is
 * missing, or is clearly a filename ("IMG_2041.jpg"), say what the photo is from what we know:
 * the product name, the colour, and which photo of the set it is.
 */
export function describeImage(
  image: { alt: string; variantId: number | null },
  context: {
    productName: string;
    /** The colour this photo shows, when it is tied to one. */
    color?: string;
    /** Zero-based position in the gallery and the gallery size, for the generic fallback. */
    position?: { index: number; total: number };
  },
): string {
  const stored = image.alt.trim();
  if (stored && !looksLikeFilename(stored) && stored !== context.productName) return stored;

  const base = context.color ? `${context.productName} in ${context.color}` : context.productName;
  const { position } = context;
  return position && position.total > 1 ? `${base}, photo ${position.index + 1} of ${position.total}` : base;
}

/** "IMG_2041.jpg", "photo.PNG", "DSC01234", "image-1": names a camera or an export would make. */
export function looksLikeFilename(text: string): boolean {
  return (
    /\.(jpe?g|png|webp|avif|gif|heic)$/i.test(text) ||
    /^(img|dsc|dscn|dscf|pxl|image|photo|picture|screenshot)[\s_-]*\d+$/i.test(text)
  );
}
