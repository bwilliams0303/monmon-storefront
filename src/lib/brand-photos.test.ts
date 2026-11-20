import { describe, expect, it } from "vitest";
import {
  brandPhoto,
  brandPhotoNote,
  brandPhotos,
  brandPhotoSrc,
  brandPhotoSrcSet,
  type BrandPhotoFile,
} from "./brand-photos";

const photo = (slot: string, index: number, widths = [2250, 1200, 800]): BrandPhotoFile => ({
  slot,
  index,
  base: `/photos/${slot}-${index}`,
  widths,
  width: widths[0],
  height: 3000,
  alt: `${slot} ${index}`,
});

const all = [photo("story", 2), photo("detailFabric", 1), photo("story", 1), photo("story", 3)];

describe("brandPhotos", () => {
  it("lists a slot's photos in order", () => {
    expect(brandPhotos("story", all).map((p) => p.index)).toEqual([1, 2, 3]);
  });

  it("returns an empty list for a slot with no photos", () => {
    expect(brandPhotos("homeHero", all)).toEqual([]);
  });

  it("brandPhoto returns the first photo or null", () => {
    expect(brandPhoto("story", all)?.index).toBe(1);
    expect(brandPhoto("homeHero", all)).toBeNull();
  });

  it("the real files give the story slot a stack and the unfilled slots nothing", () => {
    expect(brandPhotos("story").length).toBe(3);
    expect(brandPhoto("detailCollar")).not.toBeNull();
    expect(brandPhoto("homeHero")).toBeNull();
  });

  it("every real photo has alt text", () => {
    for (const slot of ["story", "detailFabric", "detailCollar", "detailRomper"] as const) {
      for (const p of brandPhotos(slot)) expect(p.alt.length).toBeGreaterThan(10);
    }
  });
});

describe("srcset", () => {
  it("lists every width, largest first", () => {
    expect(brandPhotoSrcSet(photo("story", 1))).toBe(
      "/photos/story-1-2250.webp 2250w, /photos/story-1-1200.webp 1200w, /photos/story-1-800.webp 800w",
    );
  });

  it("uses the 1200 rendition as the fallback src", () => {
    expect(brandPhotoSrc(photo("story", 1))).toBe("/photos/story-1-1200.webp");
  });

  it("falls back to the smallest rendition when all are above 1200", () => {
    expect(brandPhotoSrc(photo("story", 1, [2400, 1800]))).toBe("/photos/story-1-1800.webp");
  });
});

describe("notes", () => {
  it("has a shot note for a slot", () => {
    expect(brandPhotoNote("homeHero")).toMatch(/\w/);
  });
});
