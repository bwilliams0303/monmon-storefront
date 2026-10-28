import { describe, expect, it } from "vitest";
import { CREDIT_LEFTOVER_NOTE, discountDisplay } from "./display";

describe("discountDisplay", () => {
  it("shows a percent code as is, with no note", () => {
    expect(discountDisplay({ percentOff: 15, amountOffCents: null }, 2800)).toEqual({ worth: "15% off", note: null });
  });

  it("shows an amount-off code in full when the items cost more", () => {
    expect(discountDisplay({ percentOff: null, amountOffCents: 1000 }, 2800)).toEqual({ worth: "$10.00 off", note: null });
  });

  it("shows the full amount, with no note, when the code equals the subtotal", () => {
    expect(discountDisplay({ percentOff: null, amountOffCents: 2800 }, 2800)).toEqual({ worth: "$28.00 off", note: null });
  });

  it("caps a bigger credit at the subtotal and adds the leftover note", () => {
    expect(discountDisplay({ percentOff: null, amountOffCents: 6400 }, 2800)).toEqual({
      worth: "$28.00 off",
      note: CREDIT_LEFTOVER_NOTE,
    });
  });
});
