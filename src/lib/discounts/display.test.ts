import { describe, expect, it } from "vitest";
import { CREDIT_LEFTOVER_NOTE, SALE_ITEMS_LEFT_OUT_NOTE, discountDisplay } from "./display";

describe("discountDisplay", () => {
  it("shows a percent code as is, with no note", () => {
    expect(discountDisplay({ percentOff: 15, amountOffCents: null }, 2800, { kind: "store_credit" })).toEqual({ worth: "15% off", note: null });
  });

  it("shows an amount-off code in full when the items cost more", () => {
    expect(discountDisplay({ percentOff: null, amountOffCents: 1000 }, 2800, { kind: "store_credit" })).toEqual({ worth: "$10.00 off", note: null });
  });

  it("shows the full amount, with no note, when the code equals the subtotal", () => {
    expect(discountDisplay({ percentOff: null, amountOffCents: 2800 }, 2800, { kind: "store_credit" })).toEqual({ worth: "$28.00 off", note: null });
  });

  it("caps a bigger credit at the subtotal and adds the leftover note", () => {
    expect(discountDisplay({ percentOff: null, amountOffCents: 6400 }, 2800, { kind: "store_credit" })).toEqual({
      worth: "$28.00 off",
      note: CREDIT_LEFTOVER_NOTE,
    });
  });

  it.each(["promo", "thank_you", "welcome"] as const)("promises no leftover credit for a %s code worth more", (kind) => {
    expect(discountDisplay({ percentOff: null, amountOffCents: 2000 }, 1000, { kind })).toEqual({
      worth: "$10.00 off",
      note: null,
    });
  });

  it("still adds the sale note for a non-credit code worth more", () => {
    expect(
      discountDisplay({ percentOff: null, amountOffCents: 2000 }, 1000, { kind: "thank_you", saleItemsLeftOut: true }),
    ).toEqual({ worth: "$10.00 off", note: SALE_ITEMS_LEFT_OUT_NOTE });
  });
});
