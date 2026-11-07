/**
 * Lifestyle and detail photos for the storefront's fixed spots (home hero, the details row,
 * "Made to match", category and About pages). Product photos are separate: they come from the
 * admin.
 *
 * Until a photo exists, `src` is null and <BrandPhoto> shows a calm empty panel. In development
 * and staging the panel also shows `note`, the shot description from the style guide's shot
 * list, so it's clear what goes there.
 *
 * To add a photo: put the file in public/photos/ (about 2400px on the long side, JPEG or WebP),
 * set `src` to "/photos/<file>", and describe the picture in `alt`.
 */
export type BrandPhotoSlot = {
  src: string | null;
  alt: string;
  note: string;
};

export const BRAND_PHOTOS = {
  homeHero: {
    src: null,
    alt: "A family in matching pajamas on a cream bed in morning light",
    note: "Family in matching sets on a cream bed, morning light, faces turned away",
  },
  detailCollar: {
    src: null,
    alt: "Close-up of a scalloped collar",
    note: "Close-up: scalloped collar",
  },
  detailFabric: {
    src: null,
    alt: "Close-up of the fabric",
    note: "Close-up: fabric texture",
  },
  detailRomper: {
    src: null,
    alt: "Close-up of a baby zip romper",
    note: "Close-up: baby zip romper",
  },
  madeToMatch: {
    src: null,
    alt: "A parent holding their child, both in the same print",
    note: "Parent holding their child, both in the same print",
  },
  about: {
    src: null,
    alt: "A family in matching pajamas",
    note: "A family in matching sets, faces turned away",
  },
  fitWomen: { src: null, alt: "Scalloped collar and fabric drape", note: "Close-up: scalloped collar and fabric drape" },
  fitMen: { src: null, alt: "Notch collar and piping", note: "Close-up: notch collar and piping" },
  fitKids: { src: null, alt: "Kids' collar and relaxed fit", note: "Close-up: kids' collar and relaxed fit" },
  fitBaby: { src: null, alt: "Romper zip and soft fabric", note: "Close-up: zip and soft fabric" },
  fitDog: { src: null, alt: "A tie bandana on a dog", note: "Close-up: bandana tied on a dog" },
  familyWomen: { src: null, alt: "Women's scalloped collar set", note: "Women's scalloped collar set" },
  familyMen: { src: null, alt: "Men's notch collar set", note: "Men's notch collar set" },
  familyKids: { src: null, alt: "A child in a matching kids' set", note: "Child in a matching kids' set" },
  familyBaby: { src: null, alt: "A baby zip romper", note: "Baby zip romper" },
  familyDog: { src: null, alt: "A dog wearing a tie bandana", note: "Dog in a matching bandana" },
} as const satisfies Record<string, BrandPhotoSlot>;

export type BrandPhotoName = keyof typeof BRAND_PHOTOS;
