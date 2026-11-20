import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blend, contrastRatio, parseHex, readColorTokens } from "./contrast";

/**
 * Every text/background and component/background pair the site really uses, checked against
 * WCAG 2.1 AA: 4.5:1 for normal text, 3:1 for large text (24px+, or 18.66px+ bold) and for
 * the visible boundary of a form field and focus indicators (1.4.11).
 * Tokens come straight from src/app/globals.css, so changing a colour re-runs these.
 * Disabled controls are exempt from contrast rules (1.4.3) and aren't listed.
 * The results are recorded in docs/brand/USAGE.md.
 */

const t = readColorTokens();
const c = (name: string) => parseHex(t[name] ?? tailwind[name]);

// Tailwind's default palette entries the admin uses (hex equivalents of the v4 oklch values).
const tailwind: Record<string, string> = {
  white: "#ffffff",
  "red-50": "#fef2f2",
  "red-100": "#ffe2e2",
  "red-700": "#b91c1c",
  "red-800": "#991b1b",
  "red-900": "#7f1d1d",
  "green-100": "#dcfce7",
  "green-800": "#166534",
  "green-900": "#14532d",
  "green-950": "#052e16",
  "amber-50": "#fffbeb",
  "amber-100": "#fef3c7",
  "amber-900": "#78350f",
  "amber-950": "#451a03",
  "violet-100": "#ede9fe",
  "violet-900": "#4d179a",
};

const pageSurfaces = ["warm-white", "cream", "linen", "oat", "photo"] as const;

type Pair = { fg: string; bg: string; min: number; note?: string };

const textPairs: Pair[] = [
  // Body and muted text on every storefront surface.
  ...(["moss", "olive", "olive-deep", "stone"] as const).flatMap((fg) =>
    pageSurfaces.map((bg) => ({ fg, bg, min: 4.5 })),
  ),
  // Sage is for large text and icons only (see the large and non-text lists below).
  // Buttons and bands on Olive.
  { fg: "warm-white", bg: "olive", min: 4.5, note: "btn-primary, announcement bar, active chip" },
  { fg: "warm-white", bg: "olive-deep", min: 4.5, note: "btn-primary hover" },
  { fg: "on-olive", bg: "olive", min: 4.5, note: "join band text; home print band name and chips" },
  { fg: "warm-white", bg: "olive-deep", min: 4.5, note: "home night hero: headline, line, button focus" },
  { fg: "on-olive-muted", bg: "olive", min: 4.5, note: "join band small print; /details comparison labels and note" },
  { fg: "on-olive", bg: "olive-deep", min: 4.5, note: "/details comparison: the viscose from bamboo column" },
  { fg: "on-olive-muted", bg: "olive-deep", min: 4.5, note: "/details hero eyebrow; comparison labels in the highlighted column" },
  // The sticky banner and navbar (Hedgerow look) and the hero text panel.
  { fg: "warm-white", bg: "olive-night", min: 4.5, note: "banner and navbar text" },
  { fg: "on-olive-muted", bg: "olive-night", min: 4.5, note: "banner and navbar secondary text" },
  { fg: "lemon", bg: "olive-night", min: 4.5, note: "Gift Guide link on the dark navbar" },
  { fg: "olive", bg: "warm-white", min: 4.5, note: "btn-secondary, btn-light, the home carousel's selected chip on an Olive band and its buttons" },
  { fg: "olive", bg: "linen", min: 4.5, note: "home carousel buttons on hover" },
  { fg: "olive", bg: "linen", min: 4.5, note: "btn-secondary and btn-light hover" },
  { fg: "olive-deep", bg: "linen", min: 4.5, note: "link-caps hover" },
  { fg: "stone", bg: "oat", min: 4.5, note: "disabled btn-primary (Stone on Oat)" },
  // The temporary Gift Guide link (header on Linen, phone menu on Linen). Sale prices also use Christmas Red (below).
  { fg: "christmas-red", bg: "linen", min: 4.5, note: "Gift Guide link in the header and the phone menu" },
  { fg: "christmas-red", bg: "warm-white", min: 4.5, note: "Gift Guide link, if the bar is ever on Warm White" },
  // Sale prices: the price charged in Christmas Red, the original crossed out in Stone, on whatever
  // light surface the price sits on (cards on Warm White, the cart's Cream and Linen panels, family
  // set tiles, search, and the Warm White pill that holds the price on the home Olive band).
  ...pageSurfaces.flatMap((bg) => [
    { fg: "christmas-red", bg, min: 4.5, note: "sale price (price.tsx)" },
    { fg: "stone", bg, min: 4.5, note: "crossed-out original price (price.tsx)" },
  ]),
  { fg: "christmas-red", bg: "warm-white", min: 4.5, note: "sale price in the Warm White pill on the home Olive band" },
  { fg: "stone", bg: "warm-white", min: 4.5, note: "'From' and the original price in that pill" },
  // Photo prints (.photo-print, globals.css): the caption sits on the cream mat.
  { fg: "moss", bg: "print-mat", min: 4.5, note: "photo print caption, left half" },
  { fg: "stone", bg: "print-mat", min: 4.5, note: "photo print caption, right half" },
  // Badges and notices.
  { fg: "moss", bg: "lemon-soft", min: 4.5, note: "badge, notices" },
  // Form fields.
  { fg: "moss", bg: "cream", min: 4.5, note: ".input text" },
  { fg: "stone", bg: "cream", min: 4.5, note: ".input placeholder (no opacity)" },
  // Admin: status pills, errors, notices.
  { fg: "moss", bg: "cream", min: 4.5, note: "admin body text on cream" },
  { fg: "stone", bg: "cream", min: 4.5, note: "admin hints (stone) on cream" },
  { fg: "stone", bg: "oat", min: 4.5, note: "admin hints on oat" },
  { fg: "moss", bg: "oat", min: 4.5, note: "admin draft pill" },
  { fg: "warm-white", bg: "olive", min: 4.5, note: "admin primary button (olive)" },
  { fg: "red-700", bg: "warm-white", min: 4.5, note: "admin errors" },
  { fg: "red-700", bg: "cream", min: 4.5, note: "admin errors, danger button" },
  { fg: "red-800", bg: "red-50", min: 4.5, note: "admin danger button hover" },
  { fg: "red-900", bg: "red-50", min: 4.5, note: "admin error banner" },
  { fg: "green-800", bg: "warm-white", min: 4.5, note: "admin success text" },
  { fg: "green-800", bg: "cream", min: 4.5, note: "admin success text" },
  { fg: "green-900", bg: "green-100", min: 4.5, note: "admin active pill" },
  { fg: "red-900", bg: "red-100", min: 4.5, note: "admin refunded pill, order needs-attention tag" },
  { fg: "violet-900", bg: "violet-100", min: 4.5, note: "admin on-hold pill" },
  { fg: "green-950", bg: "green-100", min: 4.5, note: "admin selected row" },
  { fg: "amber-900", bg: "amber-100", min: 4.5, note: "admin pending pill" },
  { fg: "amber-950", bg: "amber-50", min: 4.5, note: "admin notice" },
  { fg: "moss", bg: "amber-50", min: 4.5, note: "admin notice body" },
];

describe("text contrast (4.5:1)", () => {
  for (const { fg, bg, min, note } of textPairs) {
    it(`${fg} on ${bg}${note ? ` (${note})` : ""}`, () => {
      expect(contrastRatio(c(fg), c(bg))).toBeGreaterThanOrEqual(min);
    });
  }

  it("placeholder text is not faded below 4.5:1", () => {
    // .input::placeholder paints Stone with no opacity; guard against adding one back.
    const css = readCss();
    const block = /\.input::placeholder\s*{([^}]*)}/.exec(css)?.[1] ?? "";
    expect(block).not.toMatch(/opacity/);
  });
});

describe("large text (3:1: 24px and up, or 18.66px bold)", () => {
  for (const bg of ["warm-white", "cream", "linen"] as const) {
    it(`sage on ${bg}`, () => {
      expect(contrastRatio(c("sage"), c(bg))).toBeGreaterThanOrEqual(3);
    });
  }
});

describe("non-text (3:1): icons, field borders, focus indicators", () => {
  // Decorative icons next to text don't strictly need it, but the line icons carry meaning
  // (delivery, exchange, accordion state), so hold them to 3:1 on the surfaces they sit on.
  for (const bg of ["warm-white", "cream", "linen", "oat"] as const) {
    it(`sage icon on ${bg}`, () => {
      expect(contrastRatio(c("sage"), c(bg))).toBeGreaterThanOrEqual(3);
    });
  }

  // The border that shows where a text field, select or textarea is.
  for (const bg of ["warm-white", "cream", "linen", "oat"] as const) {
    it(`input border (sage) on ${bg}`, () => {
      expect(contrastRatio(c("sage"), c(bg))).toBeGreaterThanOrEqual(3);
    });
  }

  // 2px Olive outline (Warm White on the Olive band).
  for (const bg of pageSurfaces) {
    it(`focus outline (olive) on ${bg}`, () => {
      expect(contrastRatio(c("olive"), c(bg))).toBeGreaterThanOrEqual(3);
    });
  }
  it("focus outline (warm-white) on olive", () => {
    expect(contrastRatio(c("warm-white"), c("olive"))).toBeGreaterThanOrEqual(3);
  });
  it("focus outline (warm-white) on olive-deep (home night hero)", () => {
    expect(contrastRatio(c("warm-white"), c("olive-deep"))).toBeGreaterThanOrEqual(3);
  });
  it("chip outline on the home Olive band (on-olive-line) on olive", () => {
    expect(contrastRatio(c("on-olive-line"), c("olive"))).toBeGreaterThanOrEqual(3);
  });
  it("field border on the join band (on-olive-line) on olive", () => {
    expect(contrastRatio(c("on-olive-line"), c("olive"))).toBeGreaterThanOrEqual(3);
  });
  it("selected chip on the home Olive band (warm-white fill) against the band", () => {
    expect(contrastRatio(c("warm-white"), c("olive"))).toBeGreaterThanOrEqual(3);
  });
  it("selected chip on the home Linen and Warm White bands (olive fill) against the band", () => {
    expect(contrastRatio(c("olive"), c("linen"))).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(c("olive"), c("warm-white"))).toBeGreaterThanOrEqual(3);
  });
  it("carousel button icon (olive) on its warm-white fill", () => {
    expect(contrastRatio(c("olive"), c("warm-white"))).toBeGreaterThanOrEqual(3);
  });
  it("selected chip (olive fill) against the page", () => {
    expect(contrastRatio(c("olive"), c("warm-white"))).toBeGreaterThanOrEqual(3);
  });
});

describe("helpers", () => {
  it("matches known WCAG values", () => {
    expect(contrastRatio(parseHex("#000000"), parseHex("#ffffff"))).toBeCloseTo(21, 5);
    expect(contrastRatio(parseHex("#777777"), parseHex("#ffffff"))).toBeCloseTo(4.48, 2);
  });
  it("blend mixes towards the background", () => {
    expect(blend(parseHex("#000000"), parseHex("#ffffff"), 0.5)).toEqual([128, 128, 128]);
  });
});

function readCss(): string {
  return readFileSync("src/app/globals.css", "utf8");
}
