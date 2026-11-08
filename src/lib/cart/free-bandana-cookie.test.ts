import { describe, expect, it } from "vitest";
import { parseFreeBandanaCookie } from "./free-bandana-cookie";

describe("parseFreeBandanaCookie", () => {
  it("reads a variant id", () => {
    expect(parseFreeBandanaCookie("42")).toBe(42);
  });

  it("ignores anything else, so the notice just doesn't show", () => {
    for (const bad of [undefined, "", "0", "-3", "1.5", "abc", "99999999999", "1,2"]) {
      expect(parseFreeBandanaCookie(bad)).toBeUndefined();
    }
  });
});
