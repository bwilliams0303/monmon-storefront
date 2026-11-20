// The FW26 collection, transcribed from the owner's "Mon Mon FW26 – Product Listings for the Website"
// Google Doc (Drive id EXAMPLE_DRIVE_FILE_ID, read 2026-11-20).
// Loaded by scripts/import-fw26.ts. Owner decisions on 2026-11-20:
// - every product loads Active;
// - Pine & Ornament is 15% off through December (the site banner), so its variants load at 85% with the
//   doc's price as compare_at (crossed out);
// - both dog bandanas also go in the Dog collection, which the free-bandana offer and the Dog page need
//   (src/lib/cart/free-bandana.ts), although the doc lists only their print.
// Descriptions are the doc's paragraph, a blank line, then its Details lines one per line (the product
// page keeps line breaks; a Details section is planned, docs/prompts/fw26-website-changes.md).

export type Fw26Variant = { size: string; sku: string; stock: number };

export type Fw26Product = {
  slug: string;
  name: string;
  /** Collection slugs: one cut (women, men, kids, baby, dog) and one print, plus dog for bandanas. */
  collections: string[];
  color: string;
  /** Full price in cents, before any sale. */
  priceCents: number;
  paragraph: string;
  details: string[];
  variants: Fw26Variant[];
};

/** Pine & Ornament: 15% off through December (owner, 2026-11-20). */
export const SALE_PRINT = "pine-and-ornament";
export const SALE_PERCENT_OFF = 15;

export function salePriceCents(fullCents: number): number {
  return Math.round((fullCents * (100 - SALE_PERCENT_OFF)) / 100);
}

/** The three print collections, in case a stage doesn't have them yet. Words follow the doc's copy rules. */
export const FW26_PRINTS = [
  { slug: "pine-and-ornament", name: "Pine & Ornament", description: "Evergreen sprigs and small ornaments." },
  { slug: "alpine-deer", name: "Alpine Deer", description: "Quiet deer and pines for soft nights and slow mornings." },
  { slug: "blossom", name: "Blossom", description: "Slate florals on soft beige." },
] as const;

const WASH = "Machine wash cold, inside out, on a gentle cycle. Hang or lay flat to dry, or tumble dry on low.";
const FABRIC = "95% viscose from bamboo, 5% spandex";
const KIDS_FABRIC = "95% viscose from bamboo, 5% spandex, flame resistant as required for children's sleepwear";
const RUNS_BIG = "Runs a little big, with a relaxed fit. Between sizes? Size down.";

const adultSizes = (prefix: string, stock: Record<string, number>): Fw26Variant[] =>
  Object.entries(stock).map(([size, n]) => ({ size, sku: `${prefix}-${size}`, stock: n }));

const kidsSizes = adultSizes;

const babySizes = (prefix: string, stock: [number, number, number, number, number]): Fw26Variant[] =>
  [
    ["0–3M", "0-3M"],
    ["3–6M", "3-6M"],
    ["6–12M", "6-12M"],
    ["12–18M", "12-18M"],
    ["18–24M", "18-24M"],
  ].map(([size, code], i) => ({ size, sku: `${prefix}-${code}`, stock: stock[i] }));

export const FW26_PRODUCTS: Fw26Product[] = [
  // ---------------- Blossom ----------------
  {
    slug: "blossom-womens-pajama-set",
    name: "Blossom Women's Pajama Set",
    collections: ["women", "blossom"],
    color: "Beige with slate florals",
    priceCents: 11800,
    paragraph:
      "Slate florals on soft beige, finished with our signature seashell collar and black buttons. Smooth viscose from bamboo with a fluid drape, made for slow mornings and long evenings in.",
    details: [
      FABRIC,
      "Smooth and soft, with a little stretch and a fluid drape",
      "Breathable for all-night comfort",
      "Our signature seashell collar, with a button front and a chest pocket",
      RUNS_BIG,
      "Sizes XS–XL",
      WASH,
      "Matches the Blossom girls' set",
    ],
    variants: adultSizes("BL-W", { XS: 5, S: 6, M: 5, L: 3, XL: 3 }),
  },
  {
    slug: "blossom-girls-pajama-set",
    name: "Blossom Girls' Pajama Set",
    collections: ["kids", "blossom"],
    color: "Beige with slate florals",
    priceCents: 6800,
    paragraph:
      "Blossom in miniature: the same slate florals on beige, seashell collar and black buttons as Mom's set. Smooth viscose from bamboo with a little stretch, flame resistant as required for children's sleepwear.",
    details: [
      KIDS_FABRIC,
      "A little seashell collar like Mom's, with a button front and a chest pocket",
      RUNS_BIG,
      "Sizes 2T–5T",
      WASH,
      "Matches the Blossom women's set",
    ],
    variants: kidsSizes("BL-G", { "2T": 5, "3T": 5, "4T": 4, "5T": 3 }),
  },
  // ---------------- Alpine Deer ----------------
  {
    slug: "alpine-deer-womens-pajama-set-cream",
    name: "Alpine Deer Women's Pajama Set (Cream)",
    collections: ["women", "alpine-deer"],
    color: "Cream",
    priceCents: 11800,
    paragraph:
      "Quiet deer and pines on cream, scattered with soft beige splotches and finished with our signature seashell collar. Smooth viscose from bamboo that drapes softly and breathes through the night.",
    details: [
      FABRIC,
      "Smooth and soft, with a little stretch and a fluid drape",
      "Breathable for all-night comfort",
      "Our signature seashell collar, with a button front and a chest pocket",
      RUNS_BIG,
      "Sizes XS–XL",
      WASH,
      "Matches every Alpine Deer piece, from the baby romper to the dog bandana",
    ],
    variants: adultSizes("AD-W", { XS: 5, S: 9, M: 7, L: 4, XL: 3 }),
  },
  {
    slug: "alpine-deer-mens-pajama-set-navy",
    name: "Alpine Deer Men's Pajama Set (Navy)",
    collections: ["men", "alpine-deer"],
    color: "Navy",
    priceCents: 11800,
    paragraph:
      "Quiet deer and pines on deep navy, with soft beige splotches and a classic notch collar. Smooth viscose from bamboo, relaxed through the body.",
    details: [
      FABRIC,
      "Smooth and soft, with a little stretch and an easy drape",
      "Breathable for all-night comfort",
      "Classic notch collar, with a button front and a chest pocket",
      RUNS_BIG,
      "Sizes S–XL",
      WASH,
      "Matches every Alpine Deer piece, from the baby romper to the dog bandana",
    ],
    variants: adultSizes("AD-M", { S: 5, M: 8, L: 8, XL: 4 }),
  },
  {
    slug: "alpine-deer-girls-pajama-set-cream",
    name: "Alpine Deer Girls' Pajama Set (Cream)",
    collections: ["kids", "alpine-deer"],
    color: "Cream",
    priceCents: 6800,
    paragraph:
      "Deer, pines and soft beige splotches on cream, with a little seashell collar like Mom's. Smooth viscose from bamboo with a little stretch, flame resistant as required for children's sleepwear.",
    details: [
      KIDS_FABRIC,
      "A little seashell collar like Mom's, with a button front and a chest pocket",
      RUNS_BIG,
      "Sizes 2T–5T",
      WASH,
      "Matches every Alpine Deer piece, from the baby romper to the dog bandana",
    ],
    variants: kidsSizes("AD-G", { "2T": 9, "3T": 9, "4T": 8, "5T": 5 }),
  },
  {
    slug: "alpine-deer-boys-pajama-set-navy",
    name: "Alpine Deer Boys' Pajama Set (Navy)",
    collections: ["kids", "alpine-deer"],
    color: "Navy",
    priceCents: 6800,
    paragraph:
      "Deer, pines and soft beige splotches on deep navy, with a little notch collar like Dad's. Smooth viscose from bamboo with a little stretch, flame resistant as required for children's sleepwear.",
    details: [
      KIDS_FABRIC,
      "A little notch collar like Dad's, with a button front and a chest pocket",
      RUNS_BIG,
      "Sizes 2T–5T",
      WASH,
      "Matches every Alpine Deer piece, from the baby romper to the dog bandana",
    ],
    variants: kidsSizes("AD-B", { "2T": 7, "3T": 7, "4T": 5, "5T": 4 }),
  },
  {
    slug: "alpine-deer-baby-zip-romper-cream",
    name: "Alpine Deer Baby Zip Romper (Cream)",
    collections: ["baby", "alpine-deer"],
    color: "Cream",
    priceCents: 4800,
    paragraph:
      "Deer, pines and soft beige splotches on cream, for the littlest one. A snug zip romper in viscose from bamboo, soft against brand-new skin and easy for night changes.",
    details: [
      FABRIC,
      "Smooth and soft against brand-new skin",
      "Zips up for easy night changes",
      "Fits snugly for safety: choose your baby's true size and don't size up",
      "Not flame resistant",
      "Sizes 0–3M to 18–24M",
      WASH,
    ],
    variants: babySizes("AD-BABY", [5, 5, 7, 7, 5]),
  },
  {
    slug: "alpine-deer-dog-bandana-navy",
    name: "Alpine Deer Dog Bandana (Navy)",
    collections: ["dog", "alpine-deer"],
    color: "Navy",
    priceCents: 1800,
    paragraph:
      "So the dog can match too. A triangle tie bandana in our navy Alpine Deer print, with soft beige splotches.",
    details: [FABRIC, "Triangle tie bandana, one size", "Long edge 30¾″ / 78 cm; short edges 18½″ / 47 cm each", WASH],
    variants: [{ size: "One size", sku: "AD-DOG", stock: 50 }],
  },
  // ---------------- Pine & Ornament ----------------
  {
    slug: "pine-and-ornament-womens-pajama-set",
    name: "Pine & Ornament Women's Pajama Set",
    collections: ["women", "pine-and-ornament"],
    color: "Sage",
    priceCents: 11800,
    paragraph:
      "Evergreen sprigs and small ornaments on soft sage, finished with our signature seashell collar. Smooth viscose from bamboo with a fluid drape, made for the slow days of the season.",
    details: [
      FABRIC,
      "Smooth and soft, with a little stretch and a fluid drape",
      "Breathable for all-night comfort",
      "Our signature seashell collar, with a button front and a chest pocket",
      RUNS_BIG,
      "Sizes XS–XL",
      WASH,
      "Matches every Pine & Ornament piece, from the baby romper to the dog bandana",
    ],
    variants: adultSizes("PO-W", { XS: 3, S: 4, M: 3, L: 2, XL: 1 }),
  },
  {
    slug: "pine-and-ornament-mens-pajama-set",
    name: "Pine & Ornament Men's Pajama Set",
    collections: ["men", "pine-and-ornament"],
    color: "Sage",
    priceCents: 11800,
    paragraph:
      "Evergreen sprigs and small ornaments on soft sage, with a classic notch collar. Smooth viscose from bamboo, relaxed through the body.",
    details: [
      FABRIC,
      "Smooth and soft, with a little stretch and an easy drape",
      "Breathable for all-night comfort",
      "Classic notch collar, with a button front and a chest pocket",
      RUNS_BIG,
      "Sizes S–XL",
      WASH,
      "Matches every Pine & Ornament piece, from the baby romper to the dog bandana",
    ],
    variants: adultSizes("PO-M", { S: 2, M: 4, L: 4, XL: 2 }),
  },
  {
    slug: "pine-and-ornament-girls-pajama-set",
    name: "Pine & Ornament Girls' Pajama Set",
    collections: ["kids", "pine-and-ornament"],
    color: "Sage",
    priceCents: 6800,
    paragraph:
      "Evergreen sprigs and small ornaments, with a little seashell collar like Mom's. Smooth viscose from bamboo with a little stretch, flame resistant as required for children's sleepwear.",
    details: [
      KIDS_FABRIC,
      "A little seashell collar like Mom's, with a button front and a chest pocket",
      RUNS_BIG,
      "Sizes 2T–5T",
      WASH,
      "Matches every Pine & Ornament piece, from the baby romper to the dog bandana",
    ],
    variants: kidsSizes("PO-G", { "2T": 4, "3T": 4, "4T": 3, "5T": 2 }),
  },
  {
    slug: "pine-and-ornament-boys-pajama-set",
    name: "Pine & Ornament Boys' Pajama Set",
    collections: ["kids", "pine-and-ornament"],
    color: "Sage",
    priceCents: 6800,
    paragraph:
      "Evergreen sprigs and small ornaments, with a little notch collar like Dad's. Smooth viscose from bamboo with a little stretch, flame resistant as required for children's sleepwear.",
    details: [
      KIDS_FABRIC,
      "A little notch collar like Dad's, with a button front and a chest pocket",
      RUNS_BIG,
      "Sizes 2T–5T",
      WASH,
      "Matches every Pine & Ornament piece, from the baby romper to the dog bandana",
    ],
    variants: kidsSizes("PO-B", { "2T": 3, "3T": 3, "4T": 2, "5T": 1 }),
  },
  {
    slug: "pine-and-ornament-baby-zip-romper-sage",
    name: "Pine & Ornament Baby Zip Romper (Sage)",
    collections: ["baby", "pine-and-ornament"],
    color: "Sage",
    priceCents: 4800,
    // The owner's note (2026-11-20): photos show the Alpine Deer romper, so say it's the same cut.
    paragraph:
      "Evergreen sprigs and small ornaments on soft sage. A snug zip romper in viscose from bamboo, soft against brand-new skin and easy for night changes. It's the same cut as our Alpine Deer romper in the photos, made in the Pine & Ornament print.",
    details: [
      FABRIC,
      "Smooth and soft against brand-new skin",
      "Zips up for easy night changes",
      "Fits snugly for safety: choose your baby's true size and don't size up",
      "Not flame resistant",
      "Sizes 0–3M to 18–24M",
      WASH,
    ],
    variants: babySizes("PO-BABY", [5, 5, 7, 7, 5]),
  },
  {
    slug: "pine-and-ornament-dog-bandana",
    name: "Pine & Ornament Dog Bandana",
    collections: ["dog", "pine-and-ornament"],
    color: "Sage",
    priceCents: 1800,
    paragraph:
      "So the dog can match too. A triangle tie bandana in our Pine & Ornament print, with evergreen sprigs and small ornaments.",
    details: [FABRIC, "Triangle tie bandana, one size", "Long edge 30¾″ / 78 cm; short edges 18½″ / 47 cm each", WASH],
    variants: [{ size: "One size", sku: "PO-DOG", stock: 35 }],
  },
];

export function descriptionOf(product: Fw26Product): string {
  return `${product.paragraph}\n\n${product.details.join("\n")}`;
}

/** Doc totals: 100 adult sets, 93 kids' sets, 58 baby rompers, 85 dog bandanas. */
export const DOC_TOTALS = { adult: 100, kids: 93, baby: 58, dog: 85 } as const;
