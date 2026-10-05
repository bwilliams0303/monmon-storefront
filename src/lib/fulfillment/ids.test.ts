import { describe, expect, it } from "vitest";
import { MAX_PRINT_ORDERS, parseOrderIds } from "./ids";

describe("parseOrderIds", () => {
  it("parses a comma-separated list and keeps the order", () => {
    expect(parseOrderIds("3,1,2")).toEqual({ ok: true, ids: [3, 1, 2] });
  });

  it("de-duplicates, keeping the first occurrence", () => {
    expect(parseOrderIds("5,3,5,3,1")).toEqual({ ok: true, ids: [5, 3, 1] });
  });

  it("tolerates spaces around ids", () => {
    expect(parseOrderIds(" 1, 2 ,3")).toEqual({ ok: true, ids: [1, 2, 3] });
  });

  it.each([
    ["missing", null],
    ["empty", ""],
    ["blank entry", "1,,2"],
    ["trailing comma", "1,2,"],
    ["zero", "0"],
    ["negative", "-1"],
    ["decimal", "1.5"],
    ["text", "abc"],
    ["leading zero", "01"],
    ["exponent", "1e3"],
    ["too large for the database", "99999999999"],
    ["sql", "1;drop table orders"],
  ])("rejects %s", (_name, raw) => {
    expect(parseOrderIds(raw).ok).toBe(false);
  });

  it(`accepts ${MAX_PRINT_ORDERS} ids and rejects more`, () => {
    const make = (n: number) => Array.from({ length: n }, (_, i) => i + 1).join(",");
    expect(parseOrderIds(make(MAX_PRINT_ORDERS)).ok).toBe(true);
    expect(parseOrderIds(make(MAX_PRINT_ORDERS + 1)).ok).toBe(false);
  });

  it("counts the limit before de-duplicating", () => {
    const ids = Array.from({ length: MAX_PRINT_ORDERS + 1 }, () => "7").join(",");
    expect(parseOrderIds(ids).ok).toBe(false);
  });
});
