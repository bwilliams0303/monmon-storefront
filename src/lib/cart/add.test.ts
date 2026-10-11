import { describe, expect, it } from "vitest";
import { STORE_CONFIG } from "@/lib/store-config";
import { planAdd } from "./add";

const max = STORE_CONFIG.maxQuantityPerLine;

describe("planAdd", () => {
  it("adds when stock allows", () => {
    expect(planAdd({ inCart: 1, requested: 2, available: 20 })).toEqual({
      ok: true,
      quantity: 3,
      message: "Added to cart.",
    });
  });

  it("refuses a sold-out variant", () => {
    const plan = planAdd({ inCart: 0, requested: 1, available: 0 });
    expect(plan.ok).toBe(false);
    expect(plan.message).toMatch(/sold out/i);
  });

  it("caps at availability with a friendly message", () => {
    const plan = planAdd({ inCart: 1, requested: 5, available: 3 });
    expect(plan).toMatchObject({ ok: true, quantity: 3 });
    expect(plan.message).toMatch(/only 3 available/i);
  });

  it("refuses when the cart already holds everything available", () => {
    const plan = planAdd({ inCart: 2, requested: 1, available: 2 });
    expect(plan.ok).toBe(false);
    expect(plan.message).toMatch(/all 2 available/i);
  });

  it("caps at the per-line maximum", () => {
    expect(planAdd({ inCart: max - 1, requested: 5, available: 500 })).toMatchObject({
      ok: true,
      quantity: max,
    });
    expect(planAdd({ inCart: max, requested: 1, available: 500 }).ok).toBe(false);
  });
});
