// Pure helpers shared by the server page and the client variant picker.
// No server-only imports here.
import type { CatalogImage, CatalogVariant } from "./types";

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

/** Colors in variant order. */
export function listColors(variants: readonly CatalogVariant[]): string[] {
  return unique(variants.map((v) => v.color));
}

/** Sizes in variant order. */
export function listSizes(variants: readonly CatalogVariant[]): string[] {
  return unique(variants.map((v) => v.size));
}

export function findVariant(
  variants: readonly CatalogVariant[],
  color: string | undefined,
  size: string | undefined,
): CatalogVariant | null {
  if (!color || !size) return null;
  return variants.find((v) => v.color === color && v.size === size) ?? null;
}

export function isColorSoldOut(
  variants: readonly CatalogVariant[],
  color: string,
): boolean {
  return !variants.some((v) => v.color === color && v.available > 0);
}

/** True when this color + size combination exists and can be bought. */
export function isCombinationAvailable(
  variants: readonly CatalogVariant[],
  color: string | undefined,
  size: string,
): boolean {
  return (findVariant(variants, color, size)?.available ?? 0) > 0;
}

export type Selection = {
  color: string | undefined;
  size: string | undefined;
  variant: CatalogVariant | null;
};

/**
 * Turns requested (possibly invalid, user-supplied) color/size into a valid
 * selection. Unknown colors fall back to the first color with stock; unknown
 * sizes are dropped, except that a single-size product always selects its size.
 */
export function resolveSelection(
  variants: readonly CatalogVariant[],
  requested: { color?: string; size?: string },
): Selection {
  const colors = listColors(variants);
  const sizes = listSizes(variants);

  const color =
    colors.find((c) => requested.color !== undefined && same(c, requested.color)) ??
    colors.find((c) => !isColorSoldOut(variants, c)) ??
    colors[0];

  const size =
    sizes.find((s) => requested.size !== undefined && same(s, requested.size)) ??
    (sizes.length === 1 ? sizes[0] : undefined);

  return { color, size, variant: findVariant(variants, color, size) };
}

/**
 * Images to show for a color: product-wide images (null variant_id) plus images
 * attached to a variant of that color. Falls back to every image if that leaves none.
 */
export function imagesForColor(
  images: readonly CatalogImage[],
  variants: readonly Pick<CatalogVariant, "id" | "color">[],
  color: string | undefined,
): CatalogImage[] {
  if (!color) return [...images];
  const variantIdsForColor = new Set(
    variants.filter((v) => v.color === color).map((v) => v.id),
  );
  const matching = images.filter(
    (img) => img.variantId === null || variantIdsForColor.has(img.variantId),
  );
  return matching.length > 0 ? matching : [...images];
}

/** Query string for a shareable selection, e.g. "?color=Black&size=M" ("" when empty). */
export function selectionQuery(selection: {
  color?: string;
  size?: string;
}): string {
  const params = new URLSearchParams();
  if (selection.color) params.set("color", selection.color);
  if (selection.size) params.set("size", selection.size);
  const query = params.toString();
  return query ? `?${query}` : "";
}
