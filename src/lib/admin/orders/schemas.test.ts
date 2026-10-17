import { describe, expect, it } from "vitest";
import {
  actualWeightSchema,
  bulkPackageSchema,
  bulkStatusSchema,
  orderIdsSchema,
  orderListQuerySchema,
  packageSchema,
} from "./schemas";

const valid = { name: "Small box", lengthIn: "10", widthIn: "8.5", heightIn: "4", weightOz: "12" };

describe("package preset validation", () => {
  it("accepts a good preset and converts the numbers", () => {
    expect(packageSchema.parse({ ...valid, maxContentsOz: "64" })).toEqual({
      name: "Small box",
      lengthIn: 10,
      widthIn: 8.5,
      heightIn: 4,
      weightOz: 12,
      maxContentsOz: 64,
    });
  });

  it("treats a blank or missing 'Holds up to' as not set, so it is never recommended", () => {
    expect(packageSchema.parse({ ...valid, maxContentsOz: "" }).maxContentsOz).toBeNull();
    expect(packageSchema.parse({ ...valid, maxContentsOz: "  " }).maxContentsOz).toBeNull();
    expect(packageSchema.parse(valid).maxContentsOz).toBeNull();
  });

  it.each([
    ["blank name", { name: "   " }],
    ["zero length", { lengthIn: "0" }],
    ["negative width", { widthIn: "-2" }],
    ["text height", { heightIn: "tall" }],
    ["empty weight", { weightOz: "" }],
    ["absurd weight", { weightOz: "99999" }],
    ["absurd size", { lengthIn: "500" }],
    ["zero holds-up-to", { maxContentsOz: "0" }],
    ["negative holds-up-to", { maxContentsOz: "-5" }],
    ["text holds-up-to", { maxContentsOz: "lots" }],
    ["absurd holds-up-to", { maxContentsOz: "99999" }],
  ])("rejects %s", (_label, override) => {
    expect(packageSchema.safeParse({ ...valid, ...override }).success).toBe(false);
  });
});

describe("actual weight validation", () => {
  it("accepts a positive weight with decimals, and a blank to clear it", () => {
    expect(actualWeightSchema.parse({ orderId: "4", weightOz: "41.5" })).toEqual({ orderId: 4, weightOz: 41.5 });
    expect(actualWeightSchema.parse({ orderId: "4", weightOz: "" })).toEqual({ orderId: 4, weightOz: null });
    expect(actualWeightSchema.parse({ orderId: "4" })).toEqual({ orderId: 4, weightOz: null });
  });

  it.each([["zero", "0"], ["negative", "-3"], ["text", "heavy"], ["too small", "0.05"], ["too heavy", "2401"]])(
    "rejects %s",
    (_label, weightOz) => {
      expect(actualWeightSchema.safeParse({ orderId: "4", weightOz }).success).toBe(false);
    },
  );

  it("needs a real order id", () => {
    expect(actualWeightSchema.safeParse({ orderId: "abc", weightOz: "5" }).success).toBe(false);
    expect(actualWeightSchema.safeParse({ weightOz: "5" }).success).toBe(false);
  });
});

describe("bulk order ids", () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

  it("accepts 1 to 100 positive whole numbers", () => {
    expect(orderIdsSchema.safeParse([1]).success).toBe(true);
    expect(orderIdsSchema.safeParse(ids(100)).success).toBe(true);
  });

  it.each([
    ["empty", []],
    ["more than 100", ids(101)],
    ["text ids", ["1", "2"]],
    ["non-numeric", [Number.NaN]],
    ["zero", [0]],
    ["negative", [-4]],
    ["fractions", [1.5]],
    ["not an array", "1,2"],
  ])("rejects %s", (_label, value) => {
    expect(orderIdsSchema.safeParse(value).success).toBe(false);
  });

  it("limits the bulk status to the ones an admin may set by hand", () => {
    expect(bulkStatusSchema.safeParse({ orderIds: [1], to: "on_hold" }).success).toBe(true);
    expect(bulkStatusSchema.safeParse({ orderIds: [1], to: "canceled" }).success).toBe(false);
    expect(bulkStatusSchema.safeParse({ orderIds: [1], to: "paid" }).success).toBe(false);
  });

  it("allows a null package (recommended) but not a junk one", () => {
    expect(bulkPackageSchema.safeParse({ orderIds: [1], packageId: null }).success).toBe(true);
    expect(bulkPackageSchema.safeParse({ orderIds: [1], packageId: "3" }).success).toBe(false);
    expect(bulkPackageSchema.safeParse({ orderIds: [1], packageId: 0 }).success).toBe(false);
  });
});

describe("order list query", () => {
  it("accepts the On hold filter", () => {
    expect(orderListQuerySchema.parse({ filter: "on-hold" }).filter).toBe("on-hold");
  });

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
