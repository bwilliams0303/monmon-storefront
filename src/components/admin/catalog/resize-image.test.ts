import { describe, expect, it } from "vitest";
import { fitWithin } from "./resize-image";

describe("fitWithin", () => {
  it("scales a landscape photo so the long edge is 2400", () => {
    expect(fitWithin(6000, 4000)).toEqual({ width: 2400, height: 1600 });
  });

  it("scales a portrait photo so the long edge is 2400", () => {
    expect(fitWithin(3000, 4500)).toEqual({ width: 1600, height: 2400 });
  });

  it("never scales up", () => {
    expect(fitWithin(1200, 800)).toEqual({ width: 1200, height: 800 });
    expect(fitWithin(2400, 2400)).toEqual({ width: 2400, height: 2400 });
  });

  it("rounds and never collapses a thin image to zero", () => {
    expect(fitWithin(4001, 3001)).toEqual({ width: 2400, height: 1800 });
    expect(fitWithin(24000, 3)).toEqual({ width: 2400, height: 1 });
  });

  it("takes a custom limit", () => {
    expect(fitWithin(1000, 500, 100)).toEqual({ width: 100, height: 50 });
  });
});
