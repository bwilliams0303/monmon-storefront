/**
 * Lifestyle and detail photos for the storefront's fixed spots (home hero, the details row,
 * "Made to match", category and About pages). Product photos are separate: they come from the
 * admin.
 *
 * Each slot holds a list of photos (a slot with several is a photo stack). The files are resized
 * WebP in public/photos, written by `npm run photos:import` from scripts/brand-photos.manifest.ts,
 * which also records each photo's sizes and alt text in brand-photo-files.json. Do not edit that
 * JSON by hand.
 *
 * A slot with no photos shows a calm empty panel in <BrandPhoto>; outside production the panel also
 * shows its note, the shot description from the style guide's shot list.
 */
import files from "./brand-photo-files.json";
import { buildSrcSet, photoPath } from "./photo-files";

export type BrandPhotoFile = {
  slot: string;
  index: number;
  /** Public path without the width suffix, e.g. "/photos/story-1". */
  base: string;
  /** Rendition widths, largest first. */
  widths: number[];
  /** Pixel size of the largest rendition. */
  width: number;
  height: number;
  alt: string;
  /** CSS object-position, for photos that need a different crop focus. */
  focus?: string;
};

const SLOT_NOTES = {
  homeHero: "Family in matching sets on a cream bed, morning light, faces turned away",
  detailCollar: "Close-up: scalloped collar",
  detailFabric: "Close-up: fabric texture",
  detailRomper: "Close-up: baby zip romper",
  madeToMatch: "Parent holding their child, both in the same print",
  story: "A family in matching sets by the tree",
  fitWomen: "Close-up: scalloped collar and fabric drape",
  fitMen: "Close-up: notch collar and piping",
  fitKids: "Close-up: kids' collar and relaxed fit",
  fitBaby: "Close-up: zip and soft fabric",
  fitDog: "Close-up: bandana tied on a dog",
  familyWomen: "Women's scalloped collar set",
  familyMen: "Men's notch collar set",
  familyKids: "Child in a matching kids' set",
  familyBaby: "Baby zip romper",
  familyDog: "Dog in a matching bandana",
} as const;

export type BrandPhotoName = keyof typeof SLOT_NOTES;

/** The shot description shown on an empty slot outside production. */
export const brandPhotoNote = (slot: BrandPhotoName): string => SLOT_NOTES[slot];

const ALL = files as BrandPhotoFile[];

/** Every photo in a slot, in order. Empty when the slot has no photos yet. */
export function brandPhotos(slot: BrandPhotoName, all: readonly BrandPhotoFile[] = ALL): BrandPhotoFile[] {
  return all.filter((p) => p.slot === slot).sort((a, b) => a.index - b.index);
}

/** The first photo in a slot, or null when it has none. */
export function brandPhoto(slot: BrandPhotoName, all: readonly BrandPhotoFile[] = ALL): BrandPhotoFile | null {
  return brandPhotos(slot, all)[0] ?? null;
}

/** The `srcset` for a photo. */
export const brandPhotoSrcSet = (photo: BrandPhotoFile): string => buildSrcSet(photo.base, photo.widths);

/** The `src` fallback: the largest rendition up to 1200 wide (the smallest if all are bigger). */
export function brandPhotoSrc(photo: BrandPhotoFile): string {
  const width = photo.widths.find((w) => w <= 1200) ?? photo.widths[photo.widths.length - 1];
  return photoPath(photo.slot, photo.index, width);
}
