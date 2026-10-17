import { describe, expect, it } from "vitest";
import {
  contentsWeight,
  formatWeight,
  labelWeightOz,
  recommendPackage,
  resolveShipment,
  type PackageOption,
  type WeightedItem,
} from "./recommend";

const smallMailer: PackageOption = { id: 1, name: "Small poly mailer", lengthIn: 10, widthIn: 13, heightIn: 2, weightOz: 1, maxContentsOz: 16 };
const largeMailer: PackageOption = { id: 2, name: "Large poly mailer", lengthIn: 14.5, widthIn: 19, heightIn: 4, weightOz: 2, maxContentsOz: 64 };
const mediumBox: PackageOption = { id: 3, name: "Medium box", lengthIn: 12, widthIn: 10, heightIn: 6, weightOz: 10, maxContentsOz: 128 };
const largeBox: PackageOption = { id: 4, name: "Large box", lengthIn: 16, widthIn: 12, heightIn: 8, weightOz: 16, maxContentsOz: 224 };
const PRESETS = [largeBox, smallMailer, mediumBox, largeMailer]; // deliberately unsorted

const tee = (quantity: number, weightOz: number | null = 14): WeightedItem => ({
  name: "Classic Tee (Black / M)",
  quantity,
  weightOz,
});

describe("contentsWeight", () => {
  it("adds weight times quantity", () => {
    expect(contentsWeight([tee(2, 14), tee(1, 7)])).toEqual({ totalOz: 35, missing: [] });
  });

  it("is unknown, and names each item once, when a weight is missing", () => {
    const result = contentsWeight([tee(1, null), tee(2, null), { name: "Hoodie", quantity: 1, weightOz: 20 }]);
    expect(result).toEqual({ totalOz: null, missing: ["Classic Tee (Black / M)"] });
  });

  it("does not show floating point noise", () => {
    expect(contentsWeight([{ name: "a", quantity: 3, weightOz: 0.1 }, { name: "b", quantity: 1, weightOz: 0.2 }]).totalOz).toBe(0.5);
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
    expect(labelWeightOz(0.1 + 0.2, 0.7)).toBe(2); // 0.30000000000000004 + 0.7 + 1
  });
});

describe("recommendPackage", () => {
  it("picks the smallest package by volume that holds the contents", () => {
    const result = recommendPackage([tee(3, 14)], PRESETS); // 42 oz
    // Small mailer holds 16, Large mailer (1102 in3) holds 64, Medium box is 720 in3 but holds 128.
    // The smallest volume that holds 42 oz is the Medium box (720) rather than the Large mailer (1102).
    expect(result).toMatchObject({ status: "ok", preset: { id: 3 }, contentsOz: 42, labelWeightOz: 53 });
  });

  it("picks the smallest of all when it holds the contents", () => {
    expect(recommendPackage([tee(1, 14)], PRESETS)).toMatchObject({
      status: "ok",
      preset: { id: 1 },
      labelWeightOz: 16, // 14 + 1 + 1
    });
  });

  it("holds exactly its limit (boundary included)", () => {
    expect(recommendPackage([tee(1, 16)], PRESETS)).toMatchObject({ status: "ok", preset: { id: 1 } });
    expect(recommendPackage([tee(1, 16.01)], PRESETS)).toMatchObject({ status: "ok", preset: { id: 3 } });
  });

  it("moves to the next package one ounce over", () => {
    expect(recommendPackage([tee(1, 128)], PRESETS)).toMatchObject({ status: "ok", preset: { id: 3 } });
    expect(recommendPackage([tee(1, 129)], PRESETS)).toMatchObject({ status: "ok", preset: { id: 4 } });
  });

  it("needs splitting when nothing holds it", () => {
    expect(recommendPackage([tee(1, 225)], PRESETS)).toEqual({ status: "needs_splitting", contentsOz: 225 });
    expect(recommendPackage([tee(1, 224)], PRESETS)).toMatchObject({ status: "ok", preset: { id: 4 } });
  });

  it("lists the items with no weight", () => {
    const result = recommendPackage([tee(1, 14), { name: "Pocket Tee (Navy / S)", quantity: 1, weightOz: null }], PRESETS);
    expect(result).toEqual({ status: "missing_weight", missing: ["Pocket Tee (Navy / S)"] });
  });

  it("recommends nothing when no package has a holds-up-to", () => {
    const unrated = PRESETS.map((preset) => ({ ...preset, maxContentsOz: null }));
    expect(recommendPackage([tee(1, 14)], unrated)).toEqual({ status: "no_packages", contentsOz: 14 });
    expect(recommendPackage([tee(1, 14)], [])).toEqual({ status: "no_packages", contentsOz: 14 });
  });

  it("ignores a package without a holds-up-to and still uses the others", () => {
    const presets = [{ ...smallMailer, maxContentsOz: null }, largeMailer];
    expect(recommendPackage([tee(1, 5)], presets)).toMatchObject({ status: "ok", preset: { id: 2 } });
  });

  it("breaks a volume tie by the smaller limit, then the lower id", () => {
    const a = { ...smallMailer, id: 10, maxContentsOz: 40 };
    const b = { ...smallMailer, id: 11, maxContentsOz: 30 };
    const c = { ...smallMailer, id: 9, maxContentsOz: 30 };
    expect(recommendPackage([tee(1, 5)], [a, b, c])).toMatchObject({ preset: { id: 9 } });
  });
});

describe("resolveShipment", () => {
  const base = { items: [tee(2, 14)], presets: PRESETS, chosenPresetId: null, actualWeightOz: null };

  it("uses the recommended package and calculated weight by default", () => {
    // 28 oz -> Medium box (720) is smaller than Large mailer (1102); 28 + 10 + 1.
    expect(resolveShipment(base)).toMatchObject({
      ok: true,
      preset: { id: 3 },
      weightOz: 39,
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
    const big = { ...base, items: [tee(20, 14)] };
    expect(resolveShipment(big)).toMatchObject({ ok: false, problem: "needs_splitting" });
    expect(resolveShipment({ ...big, chosenPresetId: 4 })).toMatchObject({ ok: true, weightOz: 297 });
  });

  it("refuses an order that needs splitting, in plain words, when nothing is overridden", () => {
    const result = resolveShipment({ ...base, items: [tee(20, 14)] });
    expect(result).toMatchObject({ ok: false, problem: "needs_splitting" });
    expect(result.ok ? "" : result.message).toContain("17 lb 8 oz");
  });

  it("refuses when an item has no weight, whether or not a package is chosen, unless a scale weight is typed", () => {
    const unknown = { ...base, items: [tee(1, null)] };
    expect(resolveShipment(unknown)).toMatchObject({ ok: false, problem: "missing_weight" });
    expect(resolveShipment({ ...unknown, chosenPresetId: 2 })).toMatchObject({ ok: false, problem: "missing_weight" });
    expect(resolveShipment({ ...unknown, chosenPresetId: 2, actualWeightOz: 20 })).toMatchObject({
      ok: true,
      preset: { id: 2 },
      weightOz: 20,
      contentsOz: null,
    });
  });

  it("still needs a package when the weight is known only from the scale", () => {
    expect(resolveShipment({ ...base, items: [tee(1, null)], actualWeightOz: 20 })).toMatchObject({
      ok: false,
      problem: "missing_weight",
    });
  });

  it("refuses when no package has a holds-up-to and none is chosen", () => {
    const unrated = PRESETS.map((preset) => ({ ...preset, maxContentsOz: null }));
    expect(resolveShipment({ ...base, presets: unrated })).toMatchObject({ ok: false, problem: "no_packages" });
    expect(resolveShipment({ ...base, presets: unrated, chosenPresetId: 1 })).toMatchObject({
      ok: true,
      preset: { id: 1 },
      weightOz: 30, // 28 + 1 + 1
    });
  });

  it("treats a chosen package that no longer exists as not chosen", () => {
    expect(resolveShipment({ ...base, chosenPresetId: 999 })).toMatchObject({ ok: true, preset: { id: 3 }, packageChosen: false });
  });

  it("uses the weights it is given, which is how an order's saved weights beat later edits", () => {
    // The caller resolves each item's weight (saved on the order, else the variant's current one).
    const savedAtOrderTime = resolveShipment({ ...base, items: [tee(1, 14)] });
    const afterEdit = resolveShipment({ ...base, items: [tee(1, 30)] });
    expect(savedAtOrderTime).toMatchObject({ ok: true, preset: { id: 1 }, weightOz: 16 });
    expect(afterEdit).toMatchObject({ ok: true, preset: { id: 3 }, weightOz: 41 });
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
    [20.25, "1 lb 4.3 oz"],
  ])("formats %s oz as %s", (oz, text) => {
    expect(formatWeight(oz)).toBe(text);
  });
});
