// Pure shipping weight and package logic (no server imports, so tests and client components can use it).
//
// Terms, as the admin sees them:
// - Contents weight: what the items weigh, from each size's weight.
// - Empty package weight: `PackageOption.weightOz`, what the empty box or mailer weighs.
// - Holds up to: `PackageOption.maxContentsOz`, the most contents weight a package takes.
// - Label weight: contents + empty package + 1 oz for tape and paper, rounded UP to a whole ounce.

/** Extra ounces added to every calculated label weight (tape, packing slip, filler). */
export const PACKING_ALLOWANCE_OZ = 1;

/** One line of an order (or of what is being returned), with its weight resolved. */
export type WeightedItem = {
  /** Shown when the weight is missing, e.g. "Classic Tee (Black / M)". */
  name: string;
  quantity: number;
  /** One unit, in ounces. Null when no weight was ever saved. */
  weightOz: number | null;
};

/** A package size. The database row (`PackagePreset`) fits this. */
export type PackageOption = {
  id: number;
  name: string;
  lengthIn: number;
  widthIn: number;
  heightIn: number;
  /** Empty package weight in ounces. */
  weightOz: number;
  /** Holds up to, in ounces of contents. Null: never recommended, only picked by hand. */
  maxContentsOz: number | null;
};

export type Recommendation =
  | { status: "ok"; preset: PackageOption; contentsOz: number; labelWeightOz: number }
  | { status: "missing_weight"; missing: string[] }
  | { status: "needs_splitting"; contentsOz: number }
  | { status: "no_packages"; contentsOz: number };

/** Floating point noise (0.1 + 0.2) must not push a whole number up a full ounce. */
const clean = (value: number) => Math.round(value * 10_000) / 10_000;

const volume = (preset: PackageOption) => preset.lengthIn * preset.widthIn * preset.heightIn;

/**
 * Total contents weight, or the names of the items that have no weight. Items with no weight
 * make the total unknown, so it is null then.
 */
export function contentsWeight(items: readonly WeightedItem[]): {
  totalOz: number | null;
  missing: string[];
} {
  const missing = [...new Set(items.filter((item) => item.weightOz === null).map((item) => item.name))];
  if (missing.length > 0) return { totalOz: null, missing };
  const total = items.reduce((sum, item) => sum + (item.weightOz ?? 0) * item.quantity, 0);
  return { totalOz: clean(total), missing };
}

/** Contents + empty package + 1 oz, rounded up to a whole ounce. */
export function labelWeightOz(contentsOz: number, packageEmptyOz: number): number {
  return Math.ceil(clean(contentsOz + packageEmptyOz + PACKING_ALLOWANCE_OZ));
}

/**
 * The package to recommend for `items`: the SMALLEST (by length x width x height) of the
 * presets that have a "holds up to" of at least the contents weight. Equal volumes pick the
 * one that holds less, then the lower id, so the answer never changes between page loads.
 *
 * - `missing_weight`: some item has no weight, so nothing can be recommended.
 * - `no_packages`: no preset has "holds up to" filled in.
 * - `needs_splitting`: the contents are heavier than every package holds.
 */
export function recommendPackage(
  items: readonly WeightedItem[],
  presets: readonly PackageOption[],
): Recommendation {
  const { totalOz, missing } = contentsWeight(items);
  if (totalOz === null) return { status: "missing_weight", missing };

  const rated = presets.filter(
    (preset): preset is PackageOption & { maxContentsOz: number } => preset.maxContentsOz !== null,
  );
  if (rated.length === 0) return { status: "no_packages", contentsOz: totalOz };

  const fitting = rated
    .filter((preset) => preset.maxContentsOz >= totalOz)
    .sort(
      (a, b) =>
        volume(a) - volume(b) || a.maxContentsOz - b.maxContentsOz || a.id - b.id,
    );
  const best = fitting[0];
  if (!best) return { status: "needs_splitting", contentsOz: totalOz };
  return {
    status: "ok",
    preset: best,
    contentsOz: totalOz,
    labelWeightOz: labelWeightOz(totalOz, best.weightOz),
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
      problem: "missing_weight" | "needs_splitting" | "no_packages";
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
  items: readonly WeightedItem[];
  presets: readonly PackageOption[];
  /** The package an admin picked; null = use the recommendation. A stale id is treated as null. */
  chosenPresetId: number | null;
  /** The scale weight of the packed parcel; null = work it out. */
  actualWeightOz: number | null;
}): ResolvedShipment {
  const { items, presets, chosenPresetId, actualWeightOz } = input;
  const chosen = presets.find((preset) => preset.id === chosenPresetId) ?? null;
  const recommendation = recommendPackage(items, presets);
  const { totalOz, missing } = contentsWeight(items);

  const preset = chosen ?? (recommendation.status === "ok" ? recommendation.preset : null);
  if (!preset) {
    if (recommendation.status === "missing_weight") {
      return {
        ok: false,
        problem: "missing_weight",
        message: `No weight is saved for ${list(missing)}. Pick a package size by hand and type the weight from a scale, or add the weights on the product page.`,
      };
    }
    if (recommendation.status === "needs_splitting") {
      return {
        ok: false,
        problem: "needs_splitting",
        message: `The items weigh ${formatWeight(recommendation.contentsOz)}, more than any package holds. Split the order into two parcels, or pick a package by hand.`,
      };
    }
    // Only "no_packages" is left: an "ok" recommendation always supplies a package.
    return {
      ok: false,
      problem: "no_packages",
      message:
        "No package size has \"Holds up to\" filled in, so none can be recommended. Fill it in on the Packages page, or pick a package by hand.",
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
      problem: "missing_weight",
      message: `No weight is saved for ${list(missing)}. Type the weight from a scale, or add the weights on the product page.`,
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
