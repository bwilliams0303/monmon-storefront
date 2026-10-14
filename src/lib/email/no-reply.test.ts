import { describe, expect, it } from "vitest";
import { noReplyAddress } from "./index";

describe("noReplyAddress", () => {
  it("uses the sender's own domain", () => {
    expect(noReplyAddress("orders@wearmonmon.com")).toBe("no-reply@wearmonmon.com");
    expect(noReplyAddress("orders@staging.wearmonmon.com")).toBe("no-reply@staging.wearmonmon.com");
  });

  it("reads the address out of a display-name sender and lowercases the domain", () => {
    expect(noReplyAddress("Mon Mon <orders@WearMonMon.com>")).toBe("no-reply@wearmonmon.com");
    expect(noReplyAddress("  orders@wearmonmon.com  ")).toBe("no-reply@wearmonmon.com");
  });

  it("returns null when there is no readable domain", () => {
    expect(noReplyAddress("")).toBeNull();
    expect(noReplyAddress("orders")).toBeNull();
    expect(noReplyAddress("orders@localhost")).toBeNull();
  });
});
