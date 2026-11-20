import { describe, expect, it } from "vitest";
import { followUsMode, MIN_STRIP_POSTS, PLACEHOLDER_COUNT } from "./follow-us-rules";

describe("followUsMode", () => {
  it("shows the moving row from four posts, on every stage", () => {
    expect(MIN_STRIP_POSTS).toBe(4);
    expect(followUsMode(4, true)).toBe("strip");
    expect(followUsMode(4, false)).toBe("strip");
    expect(followUsMode(12, true)).toBe("strip");
  });

  it("shows only the heading and the link with one to three posts", () => {
    for (const n of [1, 2, 3]) {
      expect(followUsMode(n, true)).toBe("link-only");
      expect(followUsMode(n, false)).toBe("link-only");
    }
  });

  it("with no posts, production shows the link only and other stages show labelled placeholders", () => {
    expect(followUsMode(0, true)).toBe("link-only");
    expect(followUsMode(0, false)).toBe("placeholders");
    expect(PLACEHOLDER_COUNT).toBe(8);
  });
});
