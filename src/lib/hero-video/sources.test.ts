import { describe, expect, it } from "vitest";
import { heroVideoMode, heroVideoSources } from "./sources";
import { heroVideoUrls } from "./urls";

const urls = heroVideoUrls("https://cdn.example.com")!;

describe("heroVideoMode", () => {
  it("never plays with reduced motion, on any screen", () => {
    expect(heroVideoMode({ reducedMotion: true, phone: true })).toBe("none");
    expect(heroVideoMode({ reducedMotion: true, phone: false })).toBe("none");
  });
  it("picks phone or desktop by width", () => {
    expect(heroVideoMode({ reducedMotion: false, phone: true })).toBe("phone");
    expect(heroVideoMode({ reducedMotion: false, phone: false })).toBe("desktop");
  });
});

describe("heroVideoSources", () => {
  it("phone: only the 720 mp4", () => {
    expect(heroVideoSources("phone", urls)).toEqual([{ src: urls.mp4720, type: "video/mp4" }]);
  });
  it("desktop: webm first, then the 1080 mp4, never the 720", () => {
    expect(heroVideoSources("desktop", urls)).toEqual([
      { src: urls.webm1080, type: "video/webm" },
      { src: urls.mp41080, type: "video/mp4" },
    ]);
  });
  it("none: no sources at all", () => {
    expect(heroVideoSources("none", urls)).toEqual([]);
  });
});
