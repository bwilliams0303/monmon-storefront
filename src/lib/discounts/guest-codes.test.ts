import { describe, expect, it } from "vitest";
import { isGuestPromoCode } from "./guest-codes";

describe("isGuestPromoCode", () => {
  it("lets guests use the Black Friday code, in any letter case, and nothing else", () => {
    expect(isGuestPromoCode("BLACK35")).toBe(true);
    expect(isGuestPromoCode("black35")).toBe(true);
    expect(isGuestPromoCode("BLACK3")).toBe(false);
    expect(isGuestPromoCode("WELCOME10")).toBe(false);
    expect(isGuestPromoCode("")).toBe(false);
  });
});
