import { describe, expect, it } from "vitest";
import { DISCOUNT_COOKIE, parseDiscountCookie } from "./discount-cookie";

describe("discount cookie", () => {
  it("is a different cookie from the cart", () => {
    expect(DISCOUNT_COOKIE).toBe("discount");
  });

  it("reads a code, upper-cased", () => {
    expect(parseDiscountCookie("spring10")).toBe("SPRING10");
  });

  it.each([undefined, "", "   ", "A".repeat(21), "has space", '{"price":1}', "<script>"])(
    "ignores %j",
    (raw) => {
      expect(parseDiscountCookie(raw)).toBeUndefined();
    },
  );
});
