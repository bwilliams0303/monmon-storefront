import { describe, expect, it } from "vitest";
import { parseProductSearchParams, parseSlug } from "./schemas";

describe("parseSlug", () => {
  it("accepts lowercase kebab-case slugs", () => {
    expect(parseSlug("classic-tee")).toBe("classic-tee");
    expect(parseSlug("tee2")).toBe("tee2");
  });

  it("rejects anything else", () => {
    for (const bad of ["", "Classic-Tee", "a b", "a/b", "-a", "a--b", "x".repeat(201), "a%27"]) {
      expect(parseSlug(bad)).toBeNull();
    }
  });
});

describe("parseProductSearchParams", () => {
  it("keeps valid color and size", () => {
    expect(parseProductSearchParams({ color: "Black", size: "M" })).toEqual({
      color: "Black",
      size: "M",
    });
  });

  it("drops arrays, empty and oversized values", () => {
    expect(
      parseProductSearchParams({ color: ["a", "b"], size: "x".repeat(101) }),
    ).toEqual({ color: undefined, size: undefined });
    expect(parseProductSearchParams({ color: "  " })).toEqual({
      color: undefined,
      size: undefined,
    });
  });

  it("tolerates non-object input", () => {
    expect(parseProductSearchParams(undefined)).toEqual({
      color: undefined,
      size: undefined,
    });
  });
});
