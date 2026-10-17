import { describe, expect, it } from "vitest";
import {
  PACKAGE_FILL_FACTOR,
  contentsWeight,
  explainRecommendation,
  fitsPackage,
  formatWeight,
  labelWeightOz,
  missingMeasurements,
  recommendPackage,
  resolveShipment,
  usableVolume,
  type MeasuredItem,
  type PackageOption,
} from "./recommend";

// Sample numbers only: the real ones are whatever the admin enters.
const smallMailer: PackageOption = { id: 1, name: "Small poly mailer", lengthIn: 13, widthIn: 10, heightIn: 2, weightOz: 1, maxContentsOz: null };
const largeMailer: PackageOption = { id: 2, name: "Large poly mailer", lengthIn: 19, widthIn: 14.5, heightIn: 4, weightOz: 2, maxContentsOz: null };
const mediumBox: PackageOption = { id: 3, name: "Medium box", lengthIn: 12, widthIn: 10, heightIn: 6, weightOz: 10, maxContentsOz: null };
const largeBox: PackageOption = { id: 4, name: "Large box", lengthIn: 16, widthIn: 12, heightIn: 8, weightOz: 16, maxContentsOz: null };
const PRESETS = [largeBox, smallMailer, mediumBox, largeMailer]; // deliberately unsorted

/** An adult set: 14 oz, folded 11 x 9 x 2 (198 in3). */
const adult = (quantity = 1, overrides: Partial<MeasuredItem> = {}): MeasuredItem => ({
  name: "Adult set (Black / M)",
  quantity,
  weightOz: 14,
  lengthIn: 11,
  widthIn: 9,
  heightIn: 2,
  ...overrides,
});

describe("contentsWeight", () => {
  it("adds weight times quantity", () => {
    expect(contentsWeight([adult(2), adult(1, { weightOz: 7 })])).toEqual({ totalOz: 35, missing: [] });
  });

  it("is unknown, and names each item once, when a weight is missing", () => {
    const result = contentsWeight([adult(1, { weightOz: null }), adult(2, { weightOz: null }), adult(1, { name: "Hoodie" })]);
    expect(result).toEqual({ totalOz: null, missing: ["Adult set (Black / M)"] });
  });

  it("does not show floating point noise", () => {
    expect(contentsWeight([adult(3, { weightOz: 0.1 }), adult(1, { name: "b", weightOz: 0.2 })]).totalOz).toBe(0.5);
  });
});

describe("missingMeasurements", () => {
  it("lists items missing a weight or any one dimension", () => {
    const items = [
      adult(1, { name: "no weight", weightOz: null }),
      adult(1, { name: "no length", lengthIn: null }),
      adult(1, { name: "no width", widthIn: null }),
      adult(1, { name: "no height", heightIn: null }),
      adult(1, { name: "complete" }),
    ];
    expect(missingMeasurements(items)).toEqual(["no weight", "no length", "no width", "no height"]);
  });
});

describe("labelWeightOz", () => {
  it("is contents + package + 1 oz", () => {
    expect(labelWeightOz(28, 2)).toBe(31);
  });

  it("rounds up to a whole ounce, never down", () => {
    expect(labelWeightOz(28.1, 2)).toBe(32);
    expect(labelWeightOz(27.01, 2)).toBe(31);
  });

  it("does not round a whole number up because of floating point", () => {
    expect(labelWeightOz(0.1 + 0.2, 0.7)).toBe(2);
  });
});

describe("fitsPackage", () => {
  it("uses 85% of the package volume", () => {
    expect(PACKAGE_FILL_FACTOR).toBe(0.85);
    expect(usableVolume(smallMailer)).toBeCloseTo(13 * 10 * 2 * 0.85);
  });

  it("fits when the total item volume is exactly the usable volume, and not one cubic inch more", () => {
    const box: PackageOption = { id: 9, name: "Cube", lengthIn: 10, widthIn: 10, heightIn: 10, weightOz: 1, maxContentsOz: null };
    // 850 in3 usable. Ten items of 85 in3 (8.5 x 10 x 1) fill it exactly.
    const flat = (quantity: number): MeasuredItem => adult(quantity, { lengthIn: 8.5, widthIn: 10, heightIn: 1 });
    expect(fitsPackage([flat(10)], box)).toBe(true);
    expect(fitsPackage([flat(11)], box)).toBe(false);
  });

  it("adds up the volume of different items", () => {
    // Small mailer: 260 in3 x 0.85 = 221 in3 usable. One 198 in3 set fits, two do not.
    expect(fitsPackage([adult(1)], smallMailer)).toBe(true);
    expect(fitsPackage([adult(1), adult(1, { name: "other" })], smallMailer)).toBe(false);
  });

  it("refuses a long item in a short package even though the volume is plenty", () => {
    const tube = adult(1, { lengthIn: 18, widthIn: 2, heightIn: 1 }); // 36 in3
    expect(fitsPackage([tube], mediumBox)).toBe(false); // longest side 18 > 12
    expect(fitsPackage([tube], largeMailer)).toBe(true); // 18 <= 19
  });

  it("compares sorted dimensions, so orientation does not matter", () => {
    const upright = adult(1, { lengthIn: 2, widthIn: 9, heightIn: 11 }); // same item turned
    expect(fitsPackage([upright], smallMailer)).toBe(fitsPackage([adult(1)], smallMailer));
    expect(fitsPackage([upright], smallMailer)).toBe(true);
  });

  it("checks every single item, not just the biggest one", () => {
    const long = adult(1, { name: "long", lengthIn: 14, widthIn: 3, heightIn: 1 });
    expect(fitsPackage([adult(1), long], smallMailer)).toBe(false);
  });

  it("respects the weight cap only when one is set", () => {
    const capped = { ...largeMailer, maxContentsOz: 28 };
    expect(fitsPackage([adult(2)], capped)).toBe(true); // 28 oz is exactly the cap
    expect(fitsPackage([adult(2, { weightOz: 14.01 })], capped)).toBe(false);
    expect(fitsPackage([adult(2, { weightOz: 500 })], largeMailer)).toBe(true); // no cap
  });

  it("does not fit when a measurement is missing", () => {
    expect(fitsPackage([adult(1, { heightIn: null })], largeBox)).toBe(false);
    expect(fitsPackage([adult(1, { weightOz: null })], largeBox)).toBe(false);
  });
});

describe("recommendPackage", () => {
  it("picks the smallest package by volume that the items fit", () => {
    // One adult set: 14 oz, 198 in3. Small mailer fits (221 usable).
    expect(recommendPackage([adult(1)], PRESETS)).toMatchObject({
      status: "ok",
      preset: { id: 1 },
      contentsOz: 14,
      itemVolumeIn3: 198,
      labelWeightOz: 16, // 14 + 1 + 1
    });
  });

  it("moves up to the next package when the volume no longer fits", () => {
    // Two sets: 396 in3. Small mailer 221 no; Medium box 720 x 0.85 = 612 yes (smaller than the 1102 mailer).
    expect(recommendPackage([adult(2)], PRESETS)).toMatchObject({ status: "ok", preset: { id: 3 }, labelWeightOz: 39 });
    // Four sets: 792 in3 > 612, so the Large poly mailer (1102 x 0.85 = 936).
    expect(recommendPackage([adult(4)], PRESETS)).toMatchObject({ status: "ok", preset: { id: 2 } });
    // Six sets: 1188 in3 > 936, so the Large box (1536 x 0.85 = 1305).
    expect(recommendPackage([adult(6)], PRESETS)).toMatchObject({ status: "ok", preset: { id: 4 } });
  });

  it("picks a package by size, not by how much it holds in weight", () => {
    // A very heavy but tiny item still goes in the smallest package when no weight caps are set.
    expect(recommendPackage([adult(1, { weightOz: 200, lengthIn: 3, widthIn: 3, heightIn: 1 })], PRESETS)).toMatchObject({
      status: "ok",
      preset: { id: 1 },
    });
  });

  it("skips a package whose weight cap is too low", () => {
    const presets = [{ ...smallMailer, maxContentsOz: 10 }, mediumBox];
    expect(recommendPackage([adult(1)], presets)).toMatchObject({ status: "ok", preset: { id: 3 } });
  });

  it("sends a long item to a long enough package", () => {
    const long = adult(1, { lengthIn: 18, widthIn: 6, heightIn: 1 }); // 108 in3
    expect(recommendPackage([long], PRESETS)).toMatchObject({ status: "ok", preset: { id: 2 } }); // only mailer > 18
  });

  it("needs splitting when nothing fits", () => {
    expect(recommendPackage([adult(8)], PRESETS)).toEqual({
      status: "needs_splitting",
      contentsOz: 112,
      itemVolumeIn3: 1584,
    });
    const tooLong = adult(1, { lengthIn: 30, widthIn: 1, heightIn: 1 });
    expect(recommendPackage([tooLong], PRESETS)).toMatchObject({ status: "needs_splitting" });
  });

  it("lists the items with no weight or size", () => {
    const result = recommendPackage([adult(1), adult(1, { name: "Pocket Tee (Navy / S)", widthIn: null })], PRESETS);
    expect(result).toEqual({ status: "missing_measurements", missing: ["Pocket Tee (Navy / S)"] });
  });

  it("has no package to recommend when there are no packages", () => {
    expect(recommendPackage([adult(1)], [])).toEqual({ status: "no_packages" });
  });

  it("breaks a volume tie by the lower id", () => {
    const a = { ...smallMailer, id: 10 };
    const b = { ...smallMailer, id: 9 };
    expect(recommendPackage([adult(1)], [a, b])).toMatchObject({ preset: { id: 9 } });
  });

  it("explains itself in one line", () => {
    const result = recommendPackage([adult(2)], PRESETS);
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(explainRecommendation(result)).toBe("Items 1 lb 12 oz, about 396 in³ → Medium box (fits up to 612 in³)");
    }
  });
});

describe("resolveShipment", () => {
  const base = { items: [adult(2)], presets: PRESETS, chosenPresetId: null, actualWeightOz: null };

  it("uses the recommended package and calculated weight by default", () => {
    expect(resolveShipment(base)).toMatchObject({
      ok: true,
      preset: { id: 3 },
      weightOz: 39, // 28 + 10 + 1
      contentsOz: 28,
      packageChosen: false,
      weightFromScale: false,
    });
  });

  it("a chosen package wins, and its own empty weight is used", () => {
    expect(resolveShipment({ ...base, chosenPresetId: 4 })).toMatchObject({
      ok: true,
      preset: { id: 4 },
      weightOz: 45, // 28 + 16 + 1
      packageChosen: true,
    });
  });

  it("a scale weight wins and is sent as typed", () => {
    expect(resolveShipment({ ...base, actualWeightOz: 41.5 })).toMatchObject({
      ok: true,
      preset: { id: 3 },
      weightOz: 41.5,
      weightFromScale: true,
    });
  });

  it("a chosen package still works when the order is too big for every package", () => {
    const big = { ...base, items: [adult(20)] };
    expect(resolveShipment(big)).toMatchObject({ ok: false, problem: "needs_splitting" });
    expect(resolveShipment({ ...big, chosenPresetId: 4 })).toMatchObject({ ok: true, weightOz: 297 }); // 280 + 16 + 1
  });

  it("refuses an order that needs splitting, in plain words, when nothing is overridden", () => {
    const result = resolveShipment({ ...base, items: [adult(20)] });
    expect(result).toMatchObject({ ok: false, problem: "needs_splitting" });
    expect(result.ok ? "" : result.message).toContain("17 lb 8 oz");
  });

  it("refuses when an item has no weight or size, unless a package and a scale weight are given", () => {
    const unknown = { ...base, items: [adult(1, { weightOz: null, heightIn: null })] };
    expect(resolveShipment(unknown)).toMatchObject({ ok: false, problem: "missing_measurements" });
    // Chosen package but no weight at all: still no way to know the weight.
    expect(resolveShipment({ ...unknown, chosenPresetId: 2 })).toMatchObject({ ok: false, problem: "missing_measurements" });
    expect(resolveShipment({ ...unknown, chosenPresetId: 2, actualWeightOz: 20 })).toMatchObject({
      ok: true,
      preset: { id: 2 },
      weightOz: 20,
      contentsOz: null,
    });
  });

  it("a chosen package and the saved weights are enough when only a dimension is missing", () => {
    const noHeight = { ...base, items: [adult(1, { heightIn: null })], chosenPresetId: 2 };
    expect(resolveShipment(noHeight)).toMatchObject({ ok: true, preset: { id: 2 }, weightOz: 17 });
    expect(resolveShipment({ ...noHeight, chosenPresetId: null })).toMatchObject({ ok: false, problem: "missing_measurements" });
  });

  it("still needs a package when the weight is known only from the scale", () => {
    expect(resolveShipment({ ...base, items: [adult(1, { weightOz: null })], actualWeightOz: 20 })).toMatchObject({
      ok: false,
      problem: "missing_measurements",
    });
  });

  it("refuses when there are no packages and none is chosen", () => {
    expect(resolveShipment({ ...base, presets: [] })).toMatchObject({ ok: false, problem: "no_packages" });
  });

  it("treats a chosen package that no longer exists as not chosen", () => {
    expect(resolveShipment({ ...base, chosenPresetId: 999 })).toMatchObject({ ok: true, preset: { id: 3 }, packageChosen: false });
  });

  it("uses the measurements it is given, which is how an order's saved ones beat later edits", () => {
    // The caller resolves each item's measurements (saved on the order, else the variant's current ones).
    const savedAtOrderTime = resolveShipment({ ...base, items: [adult(1)] });
    const afterEdit = resolveShipment({ ...base, items: [adult(1, { weightOz: 30, lengthIn: 14, widthIn: 12, heightIn: 4 })] });
    expect(savedAtOrderTime).toMatchObject({ ok: true, preset: { id: 1 }, weightOz: 16 });
    expect(afterEdit).toMatchObject({ ok: true, preset: { id: 2 }, weightOz: 33 }); // 30 + 2 + 1
  });
});

describe("formatWeight", () => {
  it.each([
    [57, "3 lb 9 oz"],
    [48, "3 lb"],
    [16, "1 lb"],
    [9, "9 oz"],
    [0.5, "0.5 oz"],
    [6.5, "6.5 oz"],
  ])("formats %s oz as %s", (oz, text) => {
    expect(formatWeight(oz)).toBe(text);
  });
});
