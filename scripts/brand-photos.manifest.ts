// The brand photos and where they come from. `npm run photos:import` reads this list, writes the
// resized WebP files into public/photos and records each photo in src/lib/brand-photo-files.json.
//
// sourcePath: a file on this Mac ("~" is the home folder). HEIC files are converted first.
// focus: optional CSS object-position for photos that crop badly when centred.
// Alt text: plain words for what is visible (pajamas, print, setting). Never name people.
//
// Faces are allowed in the story/about photos only (DESIGN.md). Other slots should crop faces out
// or turn them away.

export type ManifestEntry = {
  slot: string;
  /** 1-based position within the slot's stack. */
  index: number;
  sourcePath: string;
  alt: string;
  focus?: string;
};

export const manifest: ManifestEntry[] = [
  {
    slot: "story",
    index: 1,
    sourcePath: "~/Downloads/IMG_5792.jpg",
    alt: "A mother holding her toddler, both in matching sage green pajamas with a red ornament print, in front of a lit Christmas tree",
    focus: "50% 42%",
  },
  {
    slot: "story",
    index: 2,
    sourcePath: "~/Downloads/IMG_1779.jpg",
    alt: "A parent and a toddler in matching cream pajamas with a navy pine and deer print, seen from above beside a lit Christmas tree",
  },
  {
    slot: "story",
    index: 3,
    sourcePath: "~/Downloads/IMG_1798.jpg",
    alt: "A parent's and a toddler's hands reaching into a lit Christmas tree, in sleeves printed with navy pines and deer",
  },
  {
    slot: "detailFabric",
    index: 1,
    sourcePath: "~/Downloads/IMG_2057.jpg",
    alt: "Three folded pajama sets on a white sheet: navy pines, cream deer and sage green ornaments",
  },
  {
    slot: "detailFabric",
    index: 2,
    sourcePath: "~/Downloads/IMG_5786.jpg",
    alt: "A hand reaching into a pine tree, in a sage green pajama sleeve with a red ornament print and red piping",
  },
  {
    slot: "detailFabric",
    index: 3,
    sourcePath: "~/Downloads/IMG_5572_warm_filter.jpg",
    alt: "A cream pajama sleeve printed with navy blossoms and butterflies, edged with navy scalloped trim",
  },
  {
    slot: "detailFabric",
    index: 4,
    sourcePath: "~/Downloads/IMG_5583_warm_filter.jpg",
    alt: "A folded cream pajama top with a navy deer and pine print and scalloped trim, resting on a navy deer print set",
  },
  {
    slot: "detailCollar",
    index: 1,
    sourcePath: "~/Downloads/IMG_1923.jpg",
    alt: "A folded cream pajama top with a black scalloped collar, pocket and buttons, printed with deer and pines",
  },
  {
    slot: "detailCollar",
    index: 2,
    sourcePath: "~/Downloads/IMG_1941.HEIC",
    alt: "A sage green pajama top with red piping, red buttons and a chest pocket, on a dress form",
  },
  {
    slot: "detailCollar",
    index: 3,
    sourcePath: "~/Downloads/IMG_1916.HEIC",
    alt: "A cream pajama top with a black scalloped collar and a deer and pine print, on a dress form",
  },
  {
    slot: "detailRomper",
    index: 1,
    sourcePath: "~/Downloads/IMG_2001.jpg",
    alt: "A toddler sitting on a cream sheet in a sage green pajama set with red scalloped trim and an ornament print",
  },
  {
    slot: "detailRomper",
    index: 2,
    sourcePath: "~/Downloads/IMG_1970.jpg",
    alt: "A smiling toddler on a cream sheet in a cream pajama set with black scalloped trim and a deer and pine print",
  },
  {
    slot: "detailRomper",
    index: 3,
    sourcePath: "~/Downloads/IMG_5763.jpg",
    alt: "A toddler seen from the side in a cream zip romper printed with navy deer and pines",
  },
];
