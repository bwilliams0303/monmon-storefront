import { describe, expect, it } from "vitest";
import { HERO_VIDEO_FILES, heroVideoKey, heroVideoUrls } from "./urls";

describe("heroVideoUrls", () => {
  it("builds the three URLs under the images CDN", () => {
    expect(heroVideoUrls("https://cdn.example.com/products")).toEqual({
      webm1080: "https://cdn.example.com/products/site/hero/v1/hero-1080.webm",
      mp41080: "https://cdn.example.com/products/site/hero/v1/hero-1080.mp4",
      mp4720: "https://cdn.example.com/products/site/hero/v1/hero-720.mp4",
    });
  });

  it("ignores trailing slashes and whitespace", () => {
    expect(heroVideoUrls(" http://localhost:9090/monmon-images/ ")?.mp4720).toBe(
      "http://localhost:9090/monmon-images/site/hero/v1/hero-720.mp4",
    );
  });

  it("returns null when the CDN is missing or not a URL", () => {
    expect(heroVideoUrls(undefined)).toBeNull();
    expect(heroVideoUrls("")).toBeNull();
    expect(heroVideoUrls("   ")).toBeNull();
    expect(heroVideoUrls("not a url")).toBeNull();
  });

  it("keys match the files the upload script sends", () => {
    expect(heroVideoKey(HERO_VIDEO_FILES.webm1080.name)).toBe("site/hero/v1/hero-1080.webm");
  });
});
