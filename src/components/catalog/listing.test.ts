import { describe, expect, it } from "vitest";
import { fitAndFabricRows, sizeRangeLabel } from "@/lib/catalog/audience-content";
import type { ShopTaxonomy } from "@/lib/catalog/types";
import { buildListingView, buildMatches, listingHref, type ListingProduct } from "./listing";

const collection = (slug: string, name: string) => ({ id: 1, slug, name, description: "" });

const taxonomy: ShopTaxonomy = {
  collections: new Map([
    ["blossom", collection("blossom", "Blossom")],
    ["alpine-deer", collection("alpine-deer", "Alpine Deer")],
  ]),
  productPrints: new Map([
    [1, ["blossom"]],
    [2, ["alpine-deer"]],
    [3, ["blossom"]],
  ]),
  productAudiences: new Map([
    [1, ["women"]],
    [2, ["women"]],
    [3, ["kids"]],
  ]),
};

const product = (id: number, over: Partial<ListingProduct>): ListingProduct => ({
  id,
  slug: `p${id}`,
  name: `P${id}`,
  image: null,
  prices: [1000],
  soldOut: false,
  detail: "",
  sizes: ["S", "M"],
  createdAt: id,
  prints: taxonomy.productPrints.get(id) ?? [],
  audiences: taxonomy.productAudiences.get(id) ?? [],
  ...over,
});

const all = [
  product(1, { prices: [3000] }),
  product(2, { prices: [5000], sizes: ["M", "L"] }),
  product(3, { prices: [2000, 2500] }),
];

describe("buildListingView", () => {
  const base = { print: undefined, for: undefined, size: undefined, sort: "featured" as const };

  it("offers the prints and sizes present, and filters by them", () => {
    const view = buildListingView(all, taxonomy, { ...base, print: "blossom", size: "S" }, { audienceFilter: true });
    expect(view.printOptions.map((p) => p.slug)).toEqual(["blossom", "alpine-deer"]);
    expect(view.sizeOptions).toEqual(["S", "M", "L"]);
    expect(view.audienceOptions.map((a) => a.slug)).toEqual(["women", "kids"]);
    expect(view.items.map((p) => p.id)).toEqual([1, 3]);
  });

  it("ignores values the listing does not offer", () => {
    const view = buildListingView(all, taxonomy, { ...base, print: "nope", size: "XXL", for: "men" }, { audienceFilter: true });
    expect(view.active).toEqual(base);
    expect(view.items).toHaveLength(3);
  });

  it("only offers audiences when asked", () => {
    expect(buildListingView(all, taxonomy, base, { audienceFilter: false }).audienceOptions).toEqual([]);
  });

  it("sorts by price and by newest", () => {
    const sort = (s: "newest" | "price-asc" | "price-desc") =>
      buildListingView(all, taxonomy, { ...base, sort: s }, { audienceFilter: false }).items.map((p) => p.id);
    expect(sort("newest")).toEqual([3, 2, 1]);
    expect(sort("price-asc")).toEqual([3, 1, 2]);
    expect(sort("price-desc")).toEqual([2, 1, 3]);
  });
});

describe("buildMatches", () => {
  it("links to the other audiences that share the print", () => {
    const matches = buildMatches(all, taxonomy);
    expect(matches.get(1)).toEqual([
      {
        label: "Kids",
        href: "/collections/kids?print=blossom",
        ariaLabel: "Shop Kids in Blossom",
      },
    ]);
    // Alpine Deer only comes in Women, so there is nothing to match.
    expect(matches.has(2)).toBe(false);
  });
});

describe("listingHref", () => {
  it("leaves defaults out", () => {
    expect(listingHref("/collections/all", { sort: "featured" })).toBe("/collections/all");
    expect(listingHref("/collections/all", { print: "blossom", for: "kids", size: "M", sort: "newest" })).toBe(
      "/collections/all?print=blossom&for=kids&size=M&sort=newest",
    );
  });
});

describe("Fit & fabric rows", () => {
  it("formats the size range in the variants' order", () => {
    expect(sizeRangeLabel(["XS", "S", "M", "XL"])).toBe("Sizes XS–XL");
    expect(sizeRangeLabel(["OS"])).toBe("Size OS");
    expect(sizeRangeLabel([])).toBeNull();
  });

  it("leaves out unknown rows", () => {
    const rows = fitAndFabricRows("kids", ["2T", "8"]);
    expect(rows.map((r) => r.label)).toEqual(["Fabric", "Fit", "Exchanges"]);
    expect(rows[1].value).toBe("Snug fit. Sizes 2T–8.");
  });
});
