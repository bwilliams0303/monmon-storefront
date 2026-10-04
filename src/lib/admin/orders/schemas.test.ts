import { describe, expect, it } from "vitest";
import { orderListQuerySchema, packageSchema } from "./schemas";

const valid = { name: "Small box", lengthIn: "10", widthIn: "8.5", heightIn: "4", weightOz: "12" };

describe("package preset validation", () => {
  it("accepts a good preset and converts the numbers", () => {
    const parsed = packageSchema.parse({ ...valid, isDefault: "on" });
    expect(parsed).toEqual({
      name: "Small box",
      lengthIn: 10,
      widthIn: 8.5,
      heightIn: 4,
      weightOz: 12,
      isDefault: true,
    });
  });

  it("defaults to not-default when the checkbox is absent", () => {
    expect(packageSchema.parse(valid).isDefault).toBe(false);
  });

  it.each([
    ["blank name", { name: "   " }],
    ["zero length", { lengthIn: "0" }],
    ["negative width", { widthIn: "-2" }],
    ["text height", { heightIn: "tall" }],
    ["empty weight", { weightOz: "" }],
    ["absurd weight", { weightOz: "99999" }],
    ["absurd size", { lengthIn: "500" }],
  ])("rejects %s", (_label, override) => {
    expect(packageSchema.safeParse({ ...valid, ...override }).success).toBe(false);
  });
});

describe("order list query", () => {
  it("falls back to safe defaults for junk input", () => {
    expect(orderListQuerySchema.parse({ filter: "drop table", page: "-3" })).toEqual({
      filter: "all",
      page: 1,
    });
    expect(orderListQuerySchema.parse({})).toEqual({ filter: "all", page: 1 });
  });

  it("keeps a valid filter and page", () => {
    expect(orderListQuerySchema.parse({ filter: "to-ship", page: "3" })).toEqual({
      filter: "to-ship",
      page: 3,
    });
  });
});
