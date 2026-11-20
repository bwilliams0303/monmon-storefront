// Pure helpers for pre-sized photo files. No imports, so plain Node (scripts/) can load this file.

/** Widths we try to write for each brand photo, largest first. */
export const PHOTO_WIDTHS = [2400, 1200, 800] as const;

/**
 * The widths to write for a source that is `sourceWidth` pixels wide. Never larger than the source:
 * a source smaller than the top standard width keeps its own width as its top size, so no detail
 * is thrown away and nothing is enlarged. Largest first.
 */
export function widthsFor(sourceWidth: number): number[] {
  const widths: number[] = PHOTO_WIDTHS.filter((w) => w <= sourceWidth);
  if (sourceWidth < PHOTO_WIDTHS[0] && (widths.length === 0 || sourceWidth > widths[0])) widths.unshift(sourceWidth);
  return widths;
}

/** The public path of a photo without the width suffix, e.g. "/photos/story-1". */
export function photoBase(slot: string, index: number): string {
  return `/photos/${slot}-${index}`;
}

/** The public path of one rendition, e.g. photoPath("story", 1, 800) is "/photos/story-1-800.webp". */
export function photoPath(slot: string, index: number, width: number): string {
  return `${photoBase(slot, index)}-${width}.webp`;
}

/** The `srcset` attribute for a photo with these widths. */
export function buildSrcSet(base: string, widths: readonly number[]): string {
  return [...widths]
    .sort((a, b) => b - a)
    .map((w) => `${base}-${w}.webp ${w}w`)
    .join(", ");
}
