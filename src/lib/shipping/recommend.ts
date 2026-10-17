// Pure shipping weight and package logic (no server imports, so tests and client components can use it).
// Everything here works from what an admin typed on the Products page (each size's weight and folded
// dimensions) and the Packages page (inner dimensions, empty weight, optional weight cap). Nothing is
// built in about any garment. These numbers are for admins only; customers never see them.
//
// Terms, as the admin sees them:
// - Folded size: one folded unit's length x width x height in inches, and its weight in ounces.
// - Empty package weight: `PackageOption.weightOz`, what the empty box or mailer weighs.
// - Holds up to: `PackageOption.maxContentsOz`, an optional cap on the weight of the items inside.
// - Label weight: contents + empty package + 1 oz for tape and paper, rounded UP to a whole ounce.

/** Extra ounces added to every calculated label weight (tape, packing slip, filler). */
export const PACKING_ALLOWANCE_OZ = 1;

/**
 * The share of a package's volume the items may fill. Folded clothes don't pack perfectly (gaps at
 * the corners, bulky folds, and the poly mailer has to close), so 100% would over-promise.
 */
export const PACKAGE_FILL_FACTOR = 0.85;

/** One line of an order (or of what is being returned), with its measurements resolved. */
export type MeasuredItem = {
  /** Shown when a measurement is missing, e.g. "Classic Tee (Black / M)". */
  name: string;
  quantity: number;
  /** One folded unit, in ounces and inches. Null when it was never entered. */
  weightOz: number | null;
  lengthIn: number | null;
  widthIn: number | null;
  heightIn: number | null;
};

/** A package size. The database row (`PackagePreset`) fits this. Dimensions are inner dimensions. */
export type PackageOption = {
  id: number;
  name: string;
  lengthIn: number;
  widthIn: number;
  heightIn: number;
  /** Empty package weight in ounces. */
  weightOz: number;
  /** Optional cap on the contents' weight, in ounces. Null: no weight cap. */
  maxContentsOz: number | null;
};

export type Recommendation =
  | {
      status: "ok";
      preset: PackageOption;
      contentsOz: number;
      /** Total of length x width x height x quantity over the items, in cubic inches. */
      itemVolumeIn3: number;
      labelWeightOz: number;
    }
  | { status: "missing_measurements"; missing: string[] }
  | { status: "needs_splitting"; contentsOz: number; itemVolumeIn3: number }
  | { status: "no_packages" };

/** Floating point noise (0.1 + 0.2) must not push a whole number up a full ounce. */
const clean = (value: number) => Math.round(value * 10_000) / 10_000;

export const packageVolume = (preset: PackageOption) => preset.lengthIn * preset.widthIn * preset.heightIn;

/** How much item volume a package takes: its volume times the fill factor. */
export const usableVolume = (preset: PackageOption) => packageVolume(preset) * PACKAGE_FILL_FACTOR;

const hasWeight = (item: MeasuredItem) => item.weightOz !== null;
const hasSize = (item: MeasuredItem) =>
  item.lengthIn !== null && item.widthIn !== null && item.heightIn !== null;

const unique = (names: string[]) => [...new Set(names)];

/**
 * Total contents weight, or the names of the items that have no weight. Items with no weight
 * make the total unknown, so it is null then.
 */
export function contentsWeight(items: readonly MeasuredItem[]): {
  totalOz: number | null;
  missing: string[];
} {
  const missing = unique(items.filter((item) => !hasWeight(item)).map((item) => item.name));
  if (missing.length > 0) return { totalOz: null, missing };
  const total = items.reduce((sum, item) => sum + (item.weightOz ?? 0) * item.quantity, 0);
  return { totalOz: clean(total), missing };
}

/** Names of the items missing a weight or any of the three dimensions. */
export function missingMeasurements(items: readonly MeasuredItem[]): string[] {
  return unique(items.filter((item) => !hasWeight(item) || !hasSize(item)).map((item) => item.name));
}

/** Total of length x width x height x quantity. Only call with items that have all three dimensions. */
function totalVolume(items: readonly MeasuredItem[]): number {
  return clean(
    items.reduce((sum, item) => sum + (item.lengthIn ?? 0) * (item.widthIn ?? 0) * (item.heightIn ?? 0) * item.quantity, 0),
  );
}

const sortedDescending = (a: number, b: number, c: number) => [a, b, c].sort((x, y) => y - x);

/**
 * Whether the items fit the package. All three must hold:
 * 1. the items' total volume is at most the package volume times `PACKAGE_FILL_FACTOR`;
 * 2. every single item fits by its sorted dimensions (longest side against the longest side of the
 *    package, and so on), so a long item never goes in a short mailer;
 * 3. the contents' weight is at most "holds up to", when that is set.
 * False when an item lacks a weight or a dimension.
 */
export function fitsPackage(items: readonly MeasuredItem[], preset: PackageOption): boolean {
  if (missingMeasurements(items).length > 0) return false;
  const box = sortedDescending(preset.lengthIn, preset.widthIn, preset.heightIn);
  const everyItemFits = items.every((item) => {
    const side = sortedDescending(item.lengthIn ?? 0, item.widthIn ?? 0, item.heightIn ?? 0);
    return side.every((length, index) => length <= box[index]);
  });
  if (!everyItemFits) return false;
  if (totalVolume(items) > usableVolume(preset)) return false;
  const { totalOz } = contentsWeight(items);
  return preset.maxContentsOz === null || (totalOz ?? 0) <= preset.maxContentsOz;
}

/** Contents + empty package + 1 oz, rounded up to a whole ounce. */
export function labelWeightOz(contentsOz: number, packageEmptyOz: number): number {
  return Math.ceil(clean(contentsOz + packageEmptyOz + PACKING_ALLOWANCE_OZ));
}

/**
 * The package to recommend for `items`: the SMALLEST (by length x width x height) of the presets
 * the items fit (see `fitsPackage`). Equal volumes pick the lower id, so the answer never changes
 * between page loads.
 *
 * - `missing_measurements`: some item has no weight or no dimension, so nothing can be recommended.
 * - `no_packages`: there are no packages at all.
 * - `needs_splitting`: the items fit none of the packages.
 */
export function recommendPackage(
  items: readonly MeasuredItem[],
  presets: readonly PackageOption[],
): Recommendation {
  const missing = missingMeasurements(items);
  if (missing.length > 0) return { status: "missing_measurements", missing };
  if (presets.length === 0) return { status: "no_packages" };

  const contentsOz = contentsWeight(items).totalOz ?? 0;
  const itemVolumeIn3 = totalVolume(items);
  const best = presets
    .filter((preset) => fitsPackage(items, preset))
    .sort((a, b) => packageVolume(a) - packageVolume(b) || a.id - b.id)[0];
  if (!best) return { status: "needs_splitting", contentsOz, itemVolumeIn3 };
  return {
    status: "ok",
    preset: best,
    contentsOz,
    itemVolumeIn3,
    labelWeightOz: labelWeightOz(contentsOz, best.weightOz),
  };
}

export type ResolvedShipment =
  | {
      ok: true;
      preset: PackageOption;
      /** What goes on the label, in ounces. */
      weightOz: number;
      /** Items only; null when unknown (the weight then came from a scale). */
      contentsOz: number | null;
      /** True when an admin picked the package, false when it is the recommended one. */
      packageChosen: boolean;
      /** True when the weight is the scale weight typed by an admin. */
      weightFromScale: boolean;
    }
  | {
      ok: false;
      problem: "missing_measurements" | "needs_splitting" | "no_packages";
      /** Plain words for an admin. */
      message: string;
    };

/**
 * Package and weight for one shipment, applying the admin's overrides:
 * - package = the chosen preset if there is one, else the recommended one;
 * - weight = the scale weight if there is one, else contents + that package's empty weight + 1 oz
 *   rounded up.
 * Fails (so no label is bought) when there is no package to use or no way to know the weight.
 */
export function resolveShipment(input: {
  items: readonly MeasuredItem[];
  presets: readonly PackageOption[];
  /** The package an admin picked; null = use the recommendation. A stale id is treated as null. */
  chosenPresetId: number | null;
  /** The scale weight of the packed parcel; null = work it out. */
  actualWeightOz: number | null;
}): ResolvedShipment {
  const { items, presets, chosenPresetId, actualWeightOz } = input;
  const chosen = presets.find((preset) => preset.id === chosenPresetId) ?? null;
  const recommendation = recommendPackage(items, presets);
  const { totalOz, missing: missingWeight } = contentsWeight(items);

  const preset = chosen ?? (recommendation.status === "ok" ? recommendation.preset : null);
  if (!preset) {
    if (recommendation.status === "missing_measurements") {
      return {
        ok: false,
        problem: "missing_measurements",
        message: `No weight or folded size is saved for ${list(recommendation.missing)}. Add them on the product page, or pick a package size by hand and type the weight from a scale.`,
      };
    }
    if (recommendation.status === "needs_splitting") {
      return {
        ok: false,
        problem: "needs_splitting",
        message: `The items (${formatWeight(recommendation.contentsOz)}, about ${Math.round(recommendation.itemVolumeIn3)} in³) do not fit any package. Split the order into two parcels, or pick a package by hand.`,
      };
    }
    // Only "no_packages" is left: an "ok" recommendation always supplies a package.
    return {
      ok: false,
      problem: "no_packages",
      message: "There are no package sizes yet. Add one on the Packages page, or pick one by hand.",
    };
  }

  if (actualWeightOz !== null) {
    return {
      ok: true,
      preset,
      weightOz: actualWeightOz,
      contentsOz: totalOz,
      packageChosen: chosen !== null,
      weightFromScale: true,
    };
  }
  if (totalOz === null) {
    return {
      ok: false,
      problem: "missing_measurements",
      message: `No weight is saved for ${list(missingWeight)}. Type the weight from a scale, or add the weights on the product page.`,
    };
  }
  return {
    ok: true,
    preset,
    weightOz: labelWeightOz(totalOz, preset.weightOz),
    contentsOz: totalOz,
    packageChosen: chosen !== null,
    weightFromScale: false,
  };
}

function list(names: readonly string[]): string {
  const shown = names.slice(0, 3).join(", ");
  return names.length > 3 ? `${shown} and ${names.length - 3} more` : shown;
}

/** 57 -> "3 lb 9 oz", 48 -> "3 lb", 9 -> "9 oz", 6.5 -> "6.5 oz". */
export function formatWeight(oz: number): string {
  const total = Math.round(oz * 10) / 10;
  const pounds = Math.floor(total / 16);
  const rest = Math.round((total - pounds * 16) * 10) / 10;
  if (pounds === 0) return `${rest} oz`;
  return rest === 0 ? `${pounds} lb` : `${pounds} lb ${rest} oz`;
}

/** "Items 3 lb 2 oz, about 410 in³ → Large poly mailer (fits up to 940 in³)" */
export function explainRecommendation(recommendation: Extract<Recommendation, { status: "ok" }>): string {
  return `Items ${formatWeight(recommendation.contentsOz)}, about ${Math.round(recommendation.itemVolumeIn3)} in³ → ${recommendation.preset.name} (fits up to ${Math.round(usableVolume(recommendation.preset))} in³)`;
}
