// Which photo files go on which FW26 product, in display order (the first is the product card photo
// and the first photo in the homepage stacks). From the owner, 2026-11-20. "~" is the home folder.
// HEIC and DNG files are converted to JPEG with macOS `sips` first. Dog bandanas get the "photos in
// the works" placeholder made by scripts/fw26/placeholder.ts until real photos exist.

export const DOG_PLACEHOLDER = "placeholder:dog";

export const FW26_PHOTOS: Record<string, string[]> = {
  "blossom-womens-pajama-set": [
    "~/Downloads/IMG_5572_warm_filter.jpg",
    "~/Downloads/IMG_5567_warm_filter.jpg",
    "~/Downloads/IMG_5927.jpg",
    "~/Downloads/IMG_5928.jpg",
  ],
  "blossom-girls-pajama-set": ["~/Downloads/IMG_5572_warm_filter.jpg", "~/Downloads/IMG_5567_warm_filter.jpg"],
  "alpine-deer-womens-pajama-set-cream": [
    "~/Downloads/IMG_5936.jpg",
    "~/Downloads/IMG_5575_warm_filter.jpg",
    "~/Downloads/IMG_5940.jpg",
  ],
  "alpine-deer-mens-pajama-set-navy": [
    "~/Downloads/IMG_5754.jpg",
    "~/Downloads/IMG_5942.jpg",
    "~/Downloads/IMG_5586_warm_filter.jpg",
  ],
  "alpine-deer-girls-pajama-set-cream": [
    "~/Downloads/IMG_5575_warm_filter(1).jpg",
    "~/Downloads/IMG_1919.jpg",
    "~/Downloads/IMG_1913.jpg",
    "~/Downloads/IMG_1970_moody.jpg",
    "~/Downloads/IMG_1923.jpg",
  ],
  "alpine-deer-boys-pajama-set-navy": [
    "~/Downloads/IMG_1906.HEIC",
    "~/Downloads/IMG_1898.jpg",
    "~/Downloads/IMG_1903.jpg",
    "~/Downloads/IMG_1896.jpg",
    "~/Downloads/IMG_1887.jpg",
    "~/Downloads/IMG_1909.HEIC",
  ],
  "alpine-deer-baby-zip-romper-cream": ["~/Downloads/IMG_5763.DNG", "~/Downloads/IMG_5754.DNG"],
  "alpine-deer-dog-bandana-navy": [DOG_PLACEHOLDER],
  "pine-and-ornament-womens-pajama-set": [
    "~/Downloads/IMG_5792.jpg",
    "~/Downloads/IMG_5588_warm_filter.jpg",
    "~/Downloads/IMG_5848.jpg",
    "~/Downloads/IMG_5786.jpg",
    "~/Downloads/IMG_5776.jpg",
  ],
  "pine-and-ornament-mens-pajama-set": [
    "~/Downloads/IMG_5931.jpg",
    "~/Downloads/IMG_5786.jpg",
    "~/Downloads/IMG_5848.jpg",
  ],
  "pine-and-ornament-girls-pajama-set": [
    "~/Downloads/IMG_5792.jpg",
    "~/Downloads/IMG_5848.jpg",
    "~/Downloads/IMG_2001_moody.jpg",
    "~/Downloads/IMG_1935.jpg",
    "~/Downloads/IMG_1925.jpg",
    "~/Downloads/IMG_1941.jpg",
  ],
  "pine-and-ornament-boys-pajama-set": [
    "~/Downloads/IMG_1935.jpg",
    "~/Downloads/IMG_1925.jpg",
    "~/Downloads/IMG_1941.jpg",
    "~/Downloads/IMG_5590_warm_filter.jpg",
  ],
  // Same romper photos as Alpine Deer (same cut), then Pine & Ornament photos for the print.
  "pine-and-ornament-baby-zip-romper-sage": [
    "~/Downloads/IMG_5763.DNG",
    "~/Downloads/IMG_5754.DNG",
    "~/Downloads/IMG_5590_warm_filter.jpg",
    "~/Downloads/IMG_5792.jpg",
    "~/Downloads/IMG_5848.jpg",
  ],
  "pine-and-ornament-dog-bandana": [DOG_PLACEHOLDER],
};
