import { describe, expect, it } from "vitest";
import { aspectRatio, neighbourIndexes, shouldPlayVideo, stepIndex, swipeStep } from "./media-logic";

const base = { visible: true, reducedMotion: false, userChoice: null, viewerOpen: false } as const;

describe("shouldPlayVideo", () => {
  it("autoplays when on screen", () => {
    expect(shouldPlayVideo(base)).toBe(true);
  });
  it("never plays off screen or while the viewer is open, whatever the shopper chose", () => {
    expect(shouldPlayVideo({ ...base, visible: false })).toBe(false);
    expect(shouldPlayVideo({ ...base, visible: false, userChoice: "play" })).toBe(false);
    expect(shouldPlayVideo({ ...base, viewerOpen: true })).toBe(false);
  });
  it("respects the pause button", () => {
    expect(shouldPlayVideo({ ...base, userChoice: "pause" })).toBe(false);
  });
  it("does not autoplay with reduced motion, but plays once the shopper asks", () => {
    expect(shouldPlayVideo({ ...base, reducedMotion: true })).toBe(false);
    expect(shouldPlayVideo({ ...base, reducedMotion: true, userChoice: "play" })).toBe(true);
  });
});

describe("stepIndex", () => {
  it("wraps at both ends", () => {
    expect(stepIndex(0, 4, -1)).toBe(3);
    expect(stepIndex(3, 4, 1)).toBe(0);
    expect(stepIndex(1, 4, 1)).toBe(2);
  });
  it("copes with an empty list", () => {
    expect(stepIndex(0, 0, 1)).toBe(0);
  });
});

describe("neighbourIndexes", () => {
  it("is the previous and next items", () => {
    expect(neighbourIndexes(2, 6).sort()).toEqual([1, 3]);
    expect(neighbourIndexes(0, 6).sort()).toEqual([1, 5]);
  });
  it("has no duplicates for two items, and none for one", () => {
    expect(neighbourIndexes(0, 2)).toEqual([1]);
    expect(neighbourIndexes(0, 1)).toEqual([]);
  });
});

describe("swipeStep", () => {
  it("needs a long, mostly sideways move", () => {
    expect(swipeStep(-80, 5)).toBe(1);
    expect(swipeStep(80, -5)).toBe(-1);
    expect(swipeStep(30, 0)).toBe(0);
    expect(swipeStep(-80, 70)).toBe(0);
  });
});

describe("aspectRatio", () => {
  it("is width over height, or 4:5 when unknown", () => {
    expect(aspectRatio({ width: 1280, height: 720 })).toBeCloseTo(1.778, 2);
    expect(aspectRatio({ width: 0, height: 0 })).toBe(0.8);
  });
});
