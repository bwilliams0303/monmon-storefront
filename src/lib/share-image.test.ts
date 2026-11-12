import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_SHARE_IMAGE, shareImages } from "./share-image";

describe("share image", () => {
  it("falls back to the default picture when a page has none", () => {
    expect(shareImages(undefined)).toEqual({ images: [DEFAULT_SHARE_IMAGE] });
    expect(shareImages([])).toEqual({ images: [DEFAULT_SHARE_IMAGE] });
  });

  it("keeps a page's own pictures", () => {
    const own = { url: "https://cdn.example/p.jpg", width: 1600, height: 2000, alt: "Set" };
    expect(shareImages([own])).toEqual({ images: [own] });
  });

  it("the default picture file is a 1200x630 PNG", () => {
    const png = readFileSync(`public${DEFAULT_SHARE_IMAGE.url}`);
    expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(DEFAULT_SHARE_IMAGE.width);
    expect(png.readUInt32BE(20)).toBe(DEFAULT_SHARE_IMAGE.height);
  });
});
