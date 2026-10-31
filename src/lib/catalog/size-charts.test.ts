import { describe, expect, it } from "vitest";
import { SIZE_CHART_LIST, SIZE_CHARTS, sizeChartFor } from "./size-charts";

describe("size charts", () => {
  it("has the five charts in tab order", () => {
    expect(SIZE_CHART_LIST.map((c) => c.label)).toEqual(["Women", "Men", "Kids", "Baby", "Dog Bandana"]);
  });

  it.each(SIZE_CHART_LIST)("$label: every row has one cell per size and the chart has a note", (chart) => {
    expect(chart.note.length).toBeGreaterThan(0);
    for (const r of chart.rows) {
      expect(r.cells).toHaveLength(chart.sizes.length);
      for (const cell of r.cells) {
        expect(cell.in).not.toBe("");
        expect(cell.cm).toMatch(/cm$|kg$/);
      }
    }
  });

  it("keeps the dog bandana to one size with two edges", () => {
    expect(SIZE_CHARTS.dog.rows.map((r) => r.name)).toEqual(["Long edge", "Short edges (each)"]);
  });
});

describe("sizeChartFor", () => {
  it("takes the first audience in shop order", () => {
    expect(sizeChartFor(["kids", "women"], [], "x")).toBe("women");
  });
  it("finds the dog bandana by collection or slug", () => {
    expect(sizeChartFor([], ["dog-bandana"], "x")).toBe("dog");
    expect(sizeChartFor([], [], "blossom-bandana")).toBe("dog");
  });
  it("returns null when nothing matches", () => {
    expect(sizeChartFor([], ["essentials"], "classic-tee")).toBeNull();
  });
});
