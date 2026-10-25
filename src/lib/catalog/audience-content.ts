import type { BrandPhotoName } from "@/lib/brand-photos";
import type { AudienceSlug } from "./shop";

/**
 * Copy for the "Fit & fabric" panel on the Women, Men, Kids and Baby pages.
 *
 * Only facts the owner has confirmed are filled in. A `null` row is not shown on the page.
 *
 * TODO (owner): provide the real fabric content (e.g. the % viscose from bamboo and spandex), the
 * care instructions, and for kids and baby the sleepwear safety wording from your product label
 * (flame resistance). Replace each `null` below and the row appears on its own.
 */
export type AudienceContent = {
  fitPhoto: BrandPhotoName;
  familyPhoto: BrandPhotoName;
  /** How the pajamas fit, before the size range. */
  fitStyle: "Relaxed fit" | "Snug fit";
  /**
   * Fabric content, e.g. "95% viscose from bamboo, 5% spandex". Unknown for now. Copy it from the
   * garment's fiber-content label. Say "viscose (or rayon) made from bamboo", never just "bamboo
   * fabric" (FTC rule), and add no eco, antibacterial or "natural" claims.
   */
  fabricContent: string | null;
  /** Care instructions. Unknown for now. */
  care: string | null;
  /** Children's and baby sleepwear safety note (flame resistance). Unknown for now. */
  safety: string | null;
};

export const AUDIENCE_CONTENT: Record<AudienceSlug, AudienceContent> = {
  women: {
    fitPhoto: "fitWomen",
    familyPhoto: "familyWomen",
    fitStyle: "Relaxed fit",
    fabricContent: null,
    care: null,
    safety: null,
  },
  men: {
    fitPhoto: "fitMen",
    familyPhoto: "familyMen",
    fitStyle: "Relaxed fit",
    fabricContent: null,
    care: null,
    safety: null,
  },
  kids: {
    fitPhoto: "fitKids",
    familyPhoto: "familyKids",
    fitStyle: "Snug fit",
    fabricContent: null,
    care: null,
    safety: null,
  },
  baby: {
    fitPhoto: "fitBaby",
    familyPhoto: "familyBaby",
    fitStyle: "Snug fit",
    fabricContent: null,
    care: null,
    safety: null,
  },
};

export const FABRIC_FEEL = "Silky-soft and breathable, so you sleep comfortably.";
export const EXCHANGES = "Not the right size? Exchange for store credit.";

export function isAudienceSlug(slug: string): slug is AudienceSlug {
  return slug in AUDIENCE_CONTENT;
}

/** ["S", "M", "L", "XL"] -> "Sizes S–XL". Sizes stay in the variants' own order. */
export function sizeRangeLabel(sizes: readonly string[]): string | null {
  if (sizes.length === 0) return null;
  if (sizes.length === 1) return `Size ${sizes[0]}`;
  return `Sizes ${sizes[0]}–${sizes[sizes.length - 1]}`;
}

export type FitRow = { label: string; value: string; note?: string };

/** The labelled rows of the Fit & fabric panel; unknown (null) rows are left out. */
export function fitAndFabricRows(slug: AudienceSlug, sizes: readonly string[]): FitRow[] {
  const content = AUDIENCE_CONTENT[slug];
  const range = sizeRangeLabel(sizes);
  const rows: FitRow[] = [
    content.fabricContent
      ? { label: "Fabric", value: content.fabricContent, note: FABRIC_FEEL }
      : { label: "Fabric", value: FABRIC_FEEL },
    { label: "Fit", value: range ? `${content.fitStyle}. ${range}.` : `${content.fitStyle}.` },
  ];
  if (content.care) rows.push({ label: "Care", value: content.care });
  if (content.safety) rows.push({ label: "Safety", value: content.safety });
  rows.push({ label: "Exchanges", value: EXCHANGES });
  return rows;
}
