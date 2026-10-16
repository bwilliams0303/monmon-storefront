import { describe, expect, it } from "vitest";
import {
  parseListingSearchParams,
  parseProductSearchParams,
  parseSearchQuery,
  parseSlug,
} from "./schemas";

describe("parseListingSearchParams", () => {
  it("keeps valid values", () => {
    expect(
      parseListingSearchParams({ print: "blossom", for: "women", size: "M", sort: "price-asc" }),
    ).toEqual({ print: "blossom", for: "women", size: "M", sort: "price-asc" });
  });

  it("falls back to defaults for unknown or malformed values", () => {
    expect(
      parseListingSearchParams({ print: "Not A Slug!", for: ["a", "b"], size: " ", sort: "bogus" }),
    ).toEqual({ print: undefined, for: undefined, size: undefined, sort: "featured" });
    expect(parseListingSearchParams(undefined).sort).toBe("featured");
  });
});

describe("parseSearchQuery", () => {
  it("trims and rejects arrays and oversized text", () => {
    expect(parseSearchQuery({ q: "  blossom " })).toBe("blossom");
    expect(parseSearchQuery({ q: ["a", "b"] })).toBe("");
    expect(parseSearchQuery({ q: "x".repeat(101) })).toBe("");
    expect(parseSearchQuery({})).toBe("");
  });
});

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
