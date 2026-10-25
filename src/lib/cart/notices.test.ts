import { describe, expect, it } from "vitest";
import { cartNotice } from "./notices";

describe("cartNotice", () => {
  it("returns the text for a known key", () => {
    expect(cartNotice("stock")).toMatch(/changed while we were checking stock/);
    expect(cartNotice("canceled")).toMatch(/Checkout was canceled/);
  });

  it.each(["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf", "", "STOCK", "nope"])(
    "ignores %j",
    (key) => {
      expect(cartNotice(key)).toBeUndefined();
    },
  );

  it("ignores anything that is not a single string (repeated or missing query values)", () => {
    expect(cartNotice(undefined)).toBeUndefined();
    expect(cartNotice(["stock", "canceled"])).toBeUndefined();
    expect(cartNotice(5)).toBeUndefined();
  });
});
