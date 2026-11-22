import { AUDIENCES, type AudienceSlug } from "./shop";

/**
 * Copy for the "Fit & fabric" panel on the Women, Men, Kids, Baby and Dog pages.
 *
 * Only facts the owner has confirmed are filled in. A `null` row is not shown on the page.
 *
 * Fabric, fit, safety and care wording follows the Fabric & care page (/help/fabric-care). All
 * clothing, and the dog bandanas, are viscose from bamboo (owner, 2026-11-07). Kids' sets are flame
 * resistant, made to meet US children's sleepwear safety requirements, and have a relaxed fit (owner,
 * 2026-11-07). Baby rompers fit snugly and are not flame resistant (the required snug-fit disclosure).
 * Adults and dog bandanas make no flame claim.
 *
 * Fiber content is 95% viscose from bamboo, 5% spandex, from the garment label.
 *
 * Sizing (owner, 2026-11-22): everything is cut to drape and runs big, so between two sizes the
 * advice is to size down. The owner wants the same note on every cut page, baby and dog included.
 */
export type AudienceContent = {
  /** How the item fits, before the size range. */
  fitStyle: "Relaxed through the body" | "Snug fit" | "Triangle tie bandana" | null;
  /** Sizing advice shown under the fit line; null when there is none. */
  fitNote: string | null;
  /**
   * Fabric content, e.g. "95% viscose from bamboo, 5% spandex". Say "viscose from bamboo", never just
   * "bamboo fabric" (FTC rule), and add no eco, antibacterial or "natural" claims.
   */
  fabricContent: string | null;
  /** The line under the fabric content describing how it feels; null when it doesn't apply. */
  fabricNote: string | null;
  /** Care instructions. */
  care: string | null;
  /** Children's and baby sleepwear safety note (flame resistance, snug fit). */
  safety: string | null;
  /** True when there is no fabric fact to show yet: the Fabric row is left out instead of a generic feel line. */
  noFabricRow?: true;
};

export const FABRIC_FEEL = "Smooth, soft and breathable: you'll feel the difference the moment you slip it on.";
export const SIZING =
  "Cut generously so it drapes softly over the body, which means it runs a little big. Between two sizes? We recommend sizing down.";
const CARE = "Machine wash cold, inside out, on a gentle cycle. Hang or lay flat to dry, or tumble dry on low.";

export const AUDIENCE_CONTENT: Record<AudienceSlug, AudienceContent> = {
  women: {
    fitStyle: "Relaxed through the body",
    fitNote: SIZING,
    fabricContent: "95% viscose from bamboo, 5% spandex",
    fabricNote: FABRIC_FEEL,
    care: CARE,
    safety: null,
  },
  men: {
    fitStyle: "Relaxed through the body",
    fitNote: SIZING,
    fabricContent: "95% viscose from bamboo, 5% spandex",
    fabricNote: FABRIC_FEEL,
    care: CARE,
    safety: null,
  },
  kids: {
    fitStyle: "Relaxed through the body",
    fitNote: SIZING,
    fabricContent: "95% viscose from bamboo, 5% spandex",
    fabricNote: FABRIC_FEEL,
    care: CARE,
    safety: "Flame resistant. Made to meet US children's sleepwear safety requirements.",
  },
  baby: {
    fitStyle: "Snug fit",
    fitNote: SIZING,
    fabricContent: "95% viscose from bamboo, 5% spandex",
    fabricNote: FABRIC_FEEL,
    care: CARE,
    safety:
      "Fits snugly for safety. Choose your baby's true size and don't size up. Not flame resistant. Loose-fitting garments are more likely to catch fire.",
  },
  // Same prints and same fabric as the pajamas, so the fabric and care match. No flame claim.
  dog: {
    fitStyle: "Triangle tie bandana",
    fitNote: SIZING,
    fabricContent: "95% viscose from bamboo, 5% spandex",
    fabricNote: FABRIC_FEEL,
    care: CARE,
    safety: null,
  },
};

export const EXCHANGES = "If the size isn't quite right, exchange it for store credit.";

/** True for the slugs of the fixed cut list (Women, Men, Kids, Baby, Dog). */
export function isAudienceSlug(slug: string): slug is AudienceSlug {
  return AUDIENCES.some((a) => a.slug === slug);
}

/** ["S", "M", "L", "XL"] -> "Sizes S–XL". Sizes stay in the variants' own order. */
export function sizeRangeLabel(sizes: readonly string[]): string | null {
  if (sizes.length === 0) return null;
  if (sizes.length === 1) return /size/i.test(sizes[0]) ? sizes[0] : `Size ${sizes[0]}`;
  const first = sizes[0];
  const last = sizes[sizes.length - 1];
  // Baby ranges ("0–3M" … "18–24M") read as "Sizes 0–24M", not "Sizes 0–3M–18–24M".
  if (first.includes("–") && last.includes("–")) return `Sizes ${first.split("–")[0]}–${last.split("–").pop()}`;
  return `Sizes ${first}–${last}`;
}

export type FitRow = { label: string; value: string; note?: string };

/** The labelled rows of the Fit & fabric panel; unknown (null) rows are left out. */
export function fitAndFabricRows(slug: AudienceSlug, sizes: readonly string[]): FitRow[] {
  const content = AUDIENCE_CONTENT[slug];
  const range = sizeRangeLabel(sizes);
  const rows: FitRow[] = [];
  if (content.fabricContent) {
    rows.push({ label: "Fabric", value: content.fabricContent, ...(content.fabricNote ? { note: content.fabricNote } : {}) });
  } else if (!content.noFabricRow) {
    rows.push({ label: "Fabric", value: FABRIC_FEEL });
  }
  const fit = [content.fitStyle, range].filter(Boolean).join(". ");
  if (fit) rows.push({ label: "Fit", value: `${fit}.`, ...(content.fitNote ? { note: content.fitNote } : {}) });
  if (content.care) rows.push({ label: "Care", value: content.care });
  if (content.safety) rows.push({ label: "Safety", value: content.safety });
  rows.push({ label: "Exchanges", value: EXCHANGES });
  return rows;
}
