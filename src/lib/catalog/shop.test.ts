import { describe, expect, it } from "vitest";
import { orderPrints, PRINT_ORDER } from "./shop";

const slugs = (list: { slug: string }[]) => list.map((p) => p.slug);

describe("orderPrints", () => {
  it("puts Pine and Ornament first, then Alpine Deer, then Blossom", () => {
    expect(PRINT_ORDER).toEqual(["pine-and-ornament", "alpine-deer", "blossom"]);
    const byId = [{ slug: "blossom" }, { slug: "alpine-deer" }, { slug: "pine-and-ornament" }];
    expect(slugs(orderPrints(byId))).toEqual(["pine-and-ornament", "alpine-deer", "blossom"]);
  });

  it("puts any other print after the listed ones, in the order it came in (by id)", () => {
    const byId = [{ slug: "new-a" }, { slug: "blossom" }, { slug: "new-b" }, { slug: "pine-and-ornament" }];
    expect(slugs(orderPrints(byId))).toEqual(["pine-and-ornament", "blossom", "new-a", "new-b"]);
  });

  it("copes with a listed print that does not exist yet, and with an empty list", () => {
    expect(slugs(orderPrints([{ slug: "blossom" }, { slug: "x" }]))).toEqual(["blossom", "x"]);
    expect(orderPrints([])).toEqual([]);
  });

  it("does not change the list it is given", () => {
    const byId = [{ slug: "blossom" }, { slug: "pine-and-ornament" }];
    orderPrints(byId);
    expect(slugs(byId)).toEqual(["blossom", "pine-and-ornament"]);
  });
});
