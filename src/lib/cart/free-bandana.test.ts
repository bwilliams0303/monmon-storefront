import { describe, expect, it } from "vitest";
import {
  earnsFreeBandana,
  eligibleQuantity,
  freeBandanaIndex,
  freeLineDescription,
  legitimateFreeUnitIndex,
  plainVariantLabel,
  roleFromCutSlugs,
  setUnits,
  splitFreeBandana,
  type RuleLine,
} from "./free-bandana";

const set = (quantity: number, unitPriceCents = 6800): RuleLine => ({ role: "set", unitPriceCents, quantity });
const bandana = (quantity: number, unitPriceCents = 1800): RuleLine => ({
  role: "bandana",
  unitPriceCents,
  quantity,
});
const tee: RuleLine = { role: "other", unitPriceCents: 2800, quantity: 5 };

describe("roleFromCutSlugs", () => {
  it("calls the Dog cut a bandana, any other cut a set and no cut other", () => {
    expect(roleFromCutSlugs(["dog"])).toBe("bandana");
    expect(roleFromCutSlugs(["women"])).toBe("set");
    expect(roleFromCutSlugs(["baby", "kids"])).toBe("set");
    expect(roleFromCutSlugs([])).toBe("other");
  });

  it("never lets a product in Dog count as a set, even if it is in another cut too", () => {
    expect(roleFromCutSlugs(["women", "dog"])).toBe("bandana");
  });
});

describe("the free bandana rules", () => {
  it("earns nothing with 0 sets or 1 set", () => {
    expect(earnsFreeBandana([bandana(1)])).toBe(false);
    expect(earnsFreeBandana([set(1), bandana(1)])).toBe(false);
    expect(freeBandanaIndex([set(1), bandana(1)])).toBeNull();
  });

  it("earns one with 2 sets, counting units not lines", () => {
    expect(freeBandanaIndex([set(1), set(1), bandana(1)])).toBe(2);
    expect(freeBandanaIndex([set(2), bandana(1)])).toBe(1);
  });

  it("gives just one free bandana with 4 sets", () => {
    const lines = [set(2), set(2), bandana(1)];
    expect(freeBandanaIndex(lines)).toBe(2);
    expect(splitFreeBandana(lines).filter((line) => "free" in line)).toHaveLength(1);
  });

  it("earns nothing when the cart has two bandanas and no sets", () => {
    expect(freeBandanaIndex([bandana(2)])).toBeNull();
    expect(freeBandanaIndex([bandana(1), bandana(1, 1530)])).toBeNull();
  });

  it("makes one unit free when 2 sets come with 3 of one bandana", () => {
    const lines = [set(2), bandana(3)];
    expect(freeBandanaIndex(lines)).toBe(1);
    const split = splitFreeBandana(lines);
    expect(split).toEqual([
      set(2),
      { ...bandana(1), unitPriceCents: 0, free: true },
      bandana(2),
    ]);
  });

  it("makes the highest-priced bandana the free one", () => {
    expect(freeBandanaIndex([set(2), bandana(1, 1530), bandana(1, 1800)])).toBe(2);
    expect(freeBandanaIndex([set(2), bandana(1, 1800), bandana(1, 1530)])).toBe(1);
  });

  it("takes the first bandana when prices tie", () => {
    expect(freeBandanaIndex([set(2), bandana(1), bandana(1)])).toBe(1);
  });

  it("ignores things that are neither a set nor a bandana", () => {
    expect(freeBandanaIndex([tee, set(1), bandana(1)])).toBeNull();
    expect(freeBandanaIndex([tee, set(2), bandana(1)])).toBe(2);
  });

  it("ignores units that can't be bought (sold out or short)", () => {
    // Two sets in the cart, but one is sold out: quantity here is what can really be bought.
    expect(eligibleQuantity(1, 0)).toBe(0);
    expect(eligibleQuantity(3, 2)).toBe(2);
    expect(eligibleQuantity(2, 9)).toBe(2);
    expect(freeBandanaIndex([set(1), set(eligibleQuantity(1, 0)), bandana(1)])).toBeNull();
    // A sold-out bandana can't be the free one.
    expect(freeBandanaIndex([set(2), bandana(eligibleQuantity(1, 0)), bandana(1, 1530)])).toBe(2);
  });

  it("splits nothing when no unit is free", () => {
    const lines = [set(1), bandana(2)];
    expect(splitFreeBandana(lines)).toEqual(lines);
  });

  it("puts a single-unit free line on its own, with nothing left over", () => {
    expect(splitFreeBandana([set(2), bandana(1)])).toEqual([
      set(2),
      { ...bandana(1), unitPriceCents: 0, free: true },
    ]);
  });

  it("does not count a $0 set toward the two", () => {
    expect(setUnits([set(1), set(1, 0)])).toBe(1);
  });
});

describe("legitimateFreeUnitIndex (the webhook's check on what was charged)", () => {
  const free = (): RuleLine => ({ role: "bandana", unitPriceCents: 0, quantity: 1 });

  it("accepts exactly one $0 bandana unit beside two paid sets", () => {
    expect(legitimateFreeUnitIndex([set(2), free()])).toBe(1);
    expect(legitimateFreeUnitIndex([set(1), set(1), free(), bandana(2)])).toBe(2);
  });

  it("finds nothing when nothing was free", () => {
    expect(legitimateFreeUnitIndex([set(2), bandana(1)])).toBeNull();
  });

  it("refuses a $0 line on something that is not a bandana", () => {
    expect(legitimateFreeUnitIndex([set(2), { ...tee, unitPriceCents: 0, quantity: 1 }])).toBeNull();
    expect(legitimateFreeUnitIndex([set(2), set(1, 0)])).toBeNull();
  });

  it("refuses two free units, in two lines or one", () => {
    expect(legitimateFreeUnitIndex([set(4), free(), free()])).toBeNull();
    expect(legitimateFreeUnitIndex([set(4), { ...free(), quantity: 2 }])).toBeNull();
  });

  it("refuses a free unit without two paid sets", () => {
    expect(legitimateFreeUnitIndex([free()])).toBeNull();
    expect(legitimateFreeUnitIndex([set(1), free()])).toBeNull();
    // The second "set" was charged $0, so it does not count.
    expect(legitimateFreeUnitIndex([set(1), set(1, 0), free()])).toBeNull();
  });
});

describe("the free line's description", () => {
  it("adds a note for Stripe's page and strips it again for the order", () => {
    const description = freeLineDescription("Alpine Deer / One size");
    expect(description).toBe("Alpine Deer / One size (free with two sets)");
    expect(plainVariantLabel(description)).toBe("Alpine Deer / One size");
  });

  it("leaves a label without the note alone", () => {
    expect(plainVariantLabel("Black / M")).toBe("Black / M");
  });
});
