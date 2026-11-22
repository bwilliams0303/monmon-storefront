import { describe, expect, it } from "vitest";
import {
  AUDIENCE_CONTENT,
  FABRIC_FEEL,
  fitAndFabricRows,
  isAudienceSlug,
  sizeRangeLabel,
} from "@/lib/catalog/audience-content";
import { AUDIENCES } from "@/lib/catalog/shop";
import type { ShopTaxonomy } from "@/lib/catalog/types";
import { buildListingView, buildMatches, listingHref, type ListingProduct } from "./listing";

const collection = (slug: string, name: string) => ({ id: 1, slug, name, description: "" });

const taxonomy: ShopTaxonomy = {
  collections: new Map([
    ["blossom", collection("blossom", "Blossom")],
    ["alpine-deer", collection("alpine-deer", "Alpine Deer")],
  ]),
  printSlugs: ["blossom", "alpine-deer"],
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
  lowest: { priceCents: 1000, compareAtCents: null },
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
    expect(sizeRangeLabel(["0–3M", "3–6M", "6–12M", "12–18M", "18–24M"])).toBe("Sizes 0–24M");
  });

  it("shows the kids' rows: viscose from bamboo, a relaxed fit, and flame resistant safety wording", () => {
    const rows = fitAndFabricRows("kids", ["2T", "5T"]);
    expect(rows.map((r) => r.label)).toEqual(["Fabric", "Fit", "Care", "Safety", "Exchanges"]);
    expect(rows[0]).toEqual({ label: "Fabric", value: "95% viscose from bamboo, 5% spandex", note: FABRIC_FEEL });
    expect(rows[1].value).toBe("Relaxed through the body. Sizes 2T–5T.");
    expect(rows[2].value).toBe(
      "Machine wash cold, inside out, on a gentle cycle. Hang or lay flat to dry, or tumble dry on low.",
    );
    expect(rows[3].value).toBe(
      "Flame resistant. Made to meet US children's sleepwear safety requirements.",
    );
    expect(JSON.stringify(rows)).not.toMatch(/loose|snug/i);
  });

  it("shows the viscose feel note and snug-fit safety wording for baby", () => {
    const rows = fitAndFabricRows("baby", ["0–3M", "3–6M", "6–12M", "12–18M", "18–24M"]);
    expect(rows[0]).toEqual({ label: "Fabric", value: "95% viscose from bamboo, 5% spandex", note: FABRIC_FEEL });
    expect(rows[1].value).toBe("Snug fit. Sizes 0–24M.");
    expect(rows.find((r) => r.label === "Safety")?.value).toContain("Not flame resistant.");
  });

  it("shows the feel alone in the Fabric row when the content is unknown", () => {
    // Every audience has its fabric content filled in, so clear one for this test and restore it.
    const saved = AUDIENCE_CONTENT.kids.fabricContent;
    AUDIENCE_CONTENT.kids.fabricContent = null;
    try {
      const rows = fitAndFabricRows("kids", ["2T", "8"]);
      expect(rows[0]).toEqual({ label: "Fabric", value: FABRIC_FEEL });
    } finally {
      AUDIENCE_CONTENT.kids.fabricContent = saved;
    }
  });

  it("gives Dog the same fabric and care as the pajamas, a fit row and no flame claim", () => {
    const rows = fitAndFabricRows("dog", ["One size"]);
    expect(rows.map((r) => r.label)).toEqual(["Fabric", "Fit", "Care", "Exchanges"]);
    expect(rows[0]).toEqual({ label: "Fabric", value: "95% viscose from bamboo, 5% spandex", note: FABRIC_FEEL });
    expect(rows[1].value).toBe("Triangle tie bandana. One size.");
    expect(JSON.stringify(rows)).not.toMatch(/flame/i);
  });

  it("tells relaxed-fit shoppers the sets run big and to size down, but not baby or dog", () => {
    for (const slug of ["women", "men", "kids"] as const) {
      const fit = fitAndFabricRows(slug, ["S", "XL"]).find((r) => r.label === "Fit");
      expect(fit?.note).toMatch(/runs a little big/);
      expect(fit?.note).toMatch(/sizing down/);
    }
    for (const slug of ["baby", "dog"] as const) {
      expect(fitAndFabricRows(slug, ["S"]).find((r) => r.label === "Fit")?.note).toBeUndefined();
    }
  });

  it("makes no flame claim for adults", () => {
    for (const slug of ["women", "men"] as const) {
      expect(JSON.stringify(fitAndFabricRows(slug, ["S", "XL"]))).not.toMatch(/flame/i);
    }
  });

  it("knows the cuts: Dog is one, and nothing else is", () => {
    expect(AUDIENCES.map((a) => a.slug)).toEqual(["women", "men", "kids", "baby", "dog"]);
    expect(Object.keys(AUDIENCE_CONTENT)).toEqual(AUDIENCES.map((a) => a.slug));
    expect(isAudienceSlug("dog")).toBe(true);
    expect(isAudienceSlug("blossom")).toBe(false);
    expect(isAudienceSlug("constructor")).toBe(false);
  });

  it("uses the women's fit wording", () => {
    const rows = fitAndFabricRows("women", ["S", "XL"]);
    expect(rows[1].value).toBe("Relaxed through the body. Sizes S–XL.");
  });
});
