import { describe, expect, it } from "vitest";
import {
  initialView,
  jumpTo,
  moveKind,
  photosInOrder,
  pose,
  printCount,
  rotateNext,
  rotatePrev,
  topPhoto,
} from "./stack-order";

const tops = (count: number, steps: number, rotate: typeof rotateNext) => {
  let v = initialView(count);
  const seen = [topPhoto(v)];
  for (let i = 0; i < steps; i++) {
    v = rotate(v, count);
    seen.push(topPhoto(v));
  }
  return seen;
};

describe("stack order", () => {
  it("draws at most five prints", () => {
    expect(printCount(0)).toBe(0);
    expect(printCount(1)).toBe(1);
    expect(printCount(5)).toBe(5);
    expect(printCount(16)).toBe(5);
  });

  it("next sends the front print to the back and brings the second to the front", () => {
    const v = rotateNext(initialView(3), 3);
    expect(v.order).toEqual([1, 2, 0]);
    expect(photosInOrder(v)).toEqual([1, 2, 0]);
    expect(topPhoto(v)).toBe(1);
  });

  it("prev brings the back print to the front", () => {
    const v = rotatePrev(initialView(3), 3);
    expect(v.order).toEqual([2, 0, 1]);
    expect(topPhoto(v)).toBe(2);
  });

  it("next then prev is where it started", () => {
    const start = initialView(4);
    expect(rotatePrev(rotateNext(start, 4), 4)).toEqual(start);
  });

  it("with one photo there is one print and nothing moves", () => {
    const v = initialView(1);
    expect(v.order).toEqual([0]);
    expect(rotateNext(v, 1)).toBe(v);
    expect(rotatePrev(v, 1)).toBe(v);
    expect(moveKind(v, 0, 1)).toBe("none");
  });

  it("with two photos next and prev both swap them", () => {
    expect(tops(2, 4, rotateNext)).toEqual([0, 1, 0, 1, 0]);
    expect(tops(2, 3, rotatePrev)).toEqual([0, 1, 0, 1]);
  });

  it("with five or fewer photos every print keeps its photo", () => {
    let v = initialView(5);
    for (let i = 0; i < 7; i++) v = rotateNext(v, 5);
    expect(v.photos).toEqual([0, 1, 2, 3, 4]);
  });

  it("with more than five photos, next cycles through every photo in order, five at a time", () => {
    const count = 8;
    let v = initialView(count);
    const seen: number[] = [];
    for (let i = 0; i < count * 2; i++) {
      seen.push(topPhoto(v));
      const shown = photosInOrder(v);
      expect(shown).toEqual(Array.from({ length: 5 }, (_, j) => (topPhoto(v) + j) % count));
      expect(new Set(shown).size).toBe(5);
      v = rotateNext(v, count);
    }
    expect(seen).toEqual(Array.from({ length: count * 2 }, (_, i) => i % count));
  });

  it("with more than five photos, prev walks back through them and wraps", () => {
    const count = 7;
    expect(tops(count, 8, rotatePrev)).toEqual([0, 6, 5, 4, 3, 2, 1, 0, 6]);
    let v = rotatePrev(initialView(count), count);
    expect(photosInOrder(v)).toEqual([6, 0, 1, 2, 3]);
    v = rotateNext(v, count);
    expect(photosInOrder(v)).toEqual([0, 1, 2, 3, 4]);
  });

  it("moveKind finds the shortest move", () => {
    const v = initialView(6);
    expect(moveKind(v, 0, 6)).toBe("none");
    expect(moveKind(v, 1, 6)).toBe("next");
    expect(moveKind(v, 5, 6)).toBe("prev");
    expect(moveKind(v, 3, 6)).toBe("jump");
  });

  it("jumpTo puts the photo on top with the rest behind it, reusing prints still in the stack", () => {
    const v = jumpTo(initialView(4), 2, 4);
    expect(photosInOrder(v)).toEqual([2, 3, 0, 1]);
    expect(v.photos).toEqual([0, 1, 2, 3]);
  });

  it("jumpTo with more than five photos hands freed prints the new photos", () => {
    const count = 9;
    const v = jumpTo(initialView(count), 6, count);
    expect(photosInOrder(v)).toEqual([6, 7, 8, 0, 1]);
    expect(new Set(v.order).size).toBe(5);
    expect(topPhoto(v)).toBe(6);
  });

  it("poses repeat the last one past the fifth", () => {
    expect(pose(0)).toBe("translate(0px, 0px) rotate(-2deg)");
    expect(pose(9)).toBe(pose(4));
  });
});

describe("autoplayWait", () => {
  it("gives a photo the normal time on top", async () => {
    const { autoplayWait, SLIDE_MS } = await import("./stack-order");
    expect(autoplayWait({ isVideo: false, videoFailed: false, videoEnded: false })).toBe(SLIDE_MS);
  });

  it("waits for a video to finish, then moves on almost at once", async () => {
    const { autoplayWait, AFTER_VIDEO_MS, SLIDE_MS, VIDEO_WAIT_LIMIT_MS } = await import("./stack-order");
    expect(autoplayWait({ isVideo: true, videoFailed: false, videoEnded: false })).toBe(VIDEO_WAIT_LIMIT_MS);
    expect(VIDEO_WAIT_LIMIT_MS).toBeGreaterThan(60_000);
    expect(autoplayWait({ isVideo: true, videoFailed: false, videoEnded: true })).toBe(AFTER_VIDEO_MS);
    expect(AFTER_VIDEO_MS).toBeLessThan(SLIDE_MS);
  });

  it("treats a video that cannot play as a photo", async () => {
    const { autoplayWait, SLIDE_MS } = await import("./stack-order");
    expect(autoplayWait({ isVideo: true, videoFailed: true, videoEnded: false })).toBe(SLIDE_MS);
  });
});
