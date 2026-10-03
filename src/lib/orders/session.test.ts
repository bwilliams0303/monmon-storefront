import { describe, expect, it } from "vitest";
import { parseCustomerId } from "./session";

describe("parseCustomerId", () => {
  it("accepts positive integer strings", () => {
    expect(parseCustomerId("1")).toBe(1);
    expect(parseCustomerId("42")).toBe(42);
    expect(parseCustomerId("2147483647")).toBe(2147483647);
  });

  it("rejects everything else", () => {
    for (const bad of [
      undefined,
      null,
      "",
      "0",
      "-1",
      "01",
      "1.5",
      "1e3",
      " 7",
      "7 ",
      "abc",
      "2147483648",
      5,
    ]) {
      expect(parseCustomerId(bad), String(bad)).toBeNull();
    }
  });
});
