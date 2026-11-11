import { describe, expect, it } from "vitest";
import { CODE_OFF_REASON_CANCELED, CODE_OFF_REASON_REFUNDED } from "./one-time";
import { SHOP_TIME_ZONE } from "../store-config";

// These strings are saved in the database and used as the retry key for switching a code off,
// so they must never change by accident.
describe("saved constants", () => {
  it("keeps the code-off reasons exactly as stored", () => {
    expect(CODE_OFF_REASON_CANCELED).toBe("Order canceled");
    expect(CODE_OFF_REASON_REFUNDED).toBe("Order refunded");
  });
  it("keeps the shop time zone", () => {
    expect(SHOP_TIME_ZONE).toBe("America/Denver");
  });
});
