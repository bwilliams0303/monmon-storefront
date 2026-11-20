import { describe, expect, it } from "vitest";
import { buildSrcSet, photoBase, photoPath, PHOTO_WIDTHS, widthsFor } from "./photo-files";

describe("widthsFor", () => {
  it("uses the three standard widths for a big source", () => {
    expect(widthsFor(4032)).toEqual([2400, 1200, 800]);
    expect(widthsFor(2400)).toEqual([2400, 1200, 800]);
  });

  it("never enlarges: a smaller source keeps its own width as the top size", () => {
    expect(widthsFor(2250)).toEqual([2250, 1200, 800]);
    expect(widthsFor(1000)).toEqual([1000, 800]);
    expect(widthsFor(600)).toEqual([600]);
  });

  it("does not repeat a width", () => {
    expect(widthsFor(1200)).toEqual([1200, 800]);
    expect(widthsFor(800)).toEqual([800]);
  });

  it("never returns a width above the source or above the top standard", () => {
    for (const source of [500, 800, 900, 1200, 1800, 2250, 2400, 3024, 6000]) {
      for (const w of widthsFor(source)) {
        expect(w).toBeLessThanOrEqual(source);
        expect(w).toBeLessThanOrEqual(PHOTO_WIDTHS[0]);
      }
    }
  });
});

describe("photo paths", () => {
  it("names files slot-index-width", () => {
    expect(photoBase("story", 1)).toBe("/photos/story-1");
    expect(photoPath("detailCollar", 3, 800)).toBe("/photos/detailCollar-3-800.webp");
  });

  it("builds a srcset, largest first", () => {
    expect(buildSrcSet("/photos/story-1", [800, 2250, 1200])).toBe(
      "/photos/story-1-2250.webp 2250w, /photos/story-1-1200.webp 1200w, /photos/story-1-800.webp 800w",
    );
  });
});
