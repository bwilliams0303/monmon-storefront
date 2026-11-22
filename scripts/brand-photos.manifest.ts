// The brand photos and where they come from. `npm run photos:import` reads this list, writes the
// resized WebP files into public/photos and records each photo in src/lib/brand-photo-files.json.
//
// sourcePath: a file on this Mac ("~" is the home folder). HEIC files are converted first.
// focus: optional CSS object-position for photos that crop badly when centred.
// Alt text: plain words for what is visible (pajamas, print, setting). Never name people.
//
// Faces are allowed in the story/about photos only (DESIGN.md). Other slots should crop faces out
// or turn them away. The owner chose the Fit & fabric photo (fitFabric), faces included, 2026-11-22.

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
  // detailFabric 1 (IMG_2057, three folded sets) was taken out of the fabric stacks (owner, 2026-11-20).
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
    alt: "A cream pajama sleeve printed with navy blossoms and butterflies, edged with navy seashell trim",
  },
  {
    slot: "detailFabric",
    index: 4,
    sourcePath: "~/Downloads/IMG_5583_warm_filter.jpg",
    alt: "A folded cream pajama top with a navy deer and pine print and seashell trim, resting on a navy deer print set",
  },
  {
    slot: "detailCollar",
    index: 1,
    sourcePath: "~/Downloads/IMG_1923.jpg",
    alt: "A folded cream pajama top with a black seashell collar, pocket and buttons, printed with deer and pines",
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
    alt: "A cream pajama top with a black seashell collar and a deer and pine print, on a dress form",
  },
  {
    slot: "detailRomper",
    index: 1,
    sourcePath: "~/Downloads/IMG_2001.jpg",
    alt: "A toddler sitting on a cream sheet in a sage green pajama set with red seashell trim and an ornament print",
  },
  {
    slot: "detailRomper",
    index: 2,
    sourcePath: "~/Downloads/IMG_1970.jpg",
    alt: "A smiling toddler on a cream sheet in a cream pajama set with black seashell trim and a deer and pine print",
  },
  {
    slot: "detailRomper",
    index: 3,
    sourcePath: "~/Downloads/IMG_5763.jpg",
    alt: "A toddler seen from the side in a cream zip romper printed with navy deer and pines",
  },
  // One photo for the Fit & fabric panel on every cut page (owner, 2026-11-22).
  {
    slot: "fitFabric",
    index: 1,
    sourcePath: "~/Downloads/IMG_5754(1).jpg",
    alt: "A family on a sofa by a lit Christmas tree in matching pine and deer print pajamas, navy and cream, with a baby in a cream zip romper",
    focus: "50% 62%",
  },
];
