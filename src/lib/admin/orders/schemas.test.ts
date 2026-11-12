import { describe, expect, it } from "vitest";
import {
  bulkPackageSchema,
  bulkStatusSchema,
  buyLabelSchema,
  buyOneLabelSchema,
  orderIdSchema,
  orderIdsSchema,
  orderListQuerySchema,
  packageIdSchema,
  packageSchema,
  setFulfillmentFormSchema,
} from "./schemas";

const valid = {
  name: "Small box",
  lengthIn: "10",
  widthIn: "8.5",
  heightIn: "4",
  weightOz: "12",
};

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
    expect(packageSchema.safeParse({ ...valid, ...override }).success).toBe(
      false,
    );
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
    expect(
      bulkStatusSchema.safeParse({ orderIds: [1], to: "on_hold" }).success,
    ).toBe(true);
    expect(
      bulkStatusSchema.safeParse({ orderIds: [1], to: "canceled" }).success,
    ).toBe(false);
    expect(
      bulkStatusSchema.safeParse({ orderIds: [1], to: "paid" }).success,
    ).toBe(false);
  });

  it("allows a null package (default) but not a junk one", () => {
    expect(
      bulkPackageSchema.safeParse({ orderIds: [1], packageId: null }).success,
    ).toBe(true);
    expect(
      bulkPackageSchema.safeParse({ orderIds: [1], packageId: "3" }).success,
    ).toBe(false);
    expect(
      bulkPackageSchema.safeParse({ orderIds: [1], packageId: 0 }).success,
    ).toBe(false);
  });
});

describe("order list query", () => {
  it("accepts the On hold filter", () => {
    expect(orderListQuerySchema.parse({ filter: "on-hold" }).filter).toBe(
      "on-hold",
    );
  });

  it("falls back to safe defaults for junk input", () => {
    expect(
      orderListQuerySchema.parse({ filter: "drop table", page: "-3" }),
    ).toEqual({
      filter: "all",
      page: 1,
    });
    expect(orderListQuerySchema.parse({})).toEqual({ filter: "all", page: 1 });
  });

  it("keeps a valid filter and page", () => {
    expect(
      orderListQuerySchema.parse({ filter: "to-ship", page: "3" }),
    ).toEqual({
      filter: "to-ship",
      page: 3,
    });
  });
});

describe("ids above the Postgres int4 range", () => {
  const TOO_BIG = 2147483648;

  it("accepts the largest int4 id and refuses the next one", () => {
    expect(orderIdSchema.safeParse({ orderId: "2147483647" }).success).toBe(
      true,
    );
    expect(orderIdSchema.safeParse({ orderId: String(TOO_BIG) }).success).toBe(
      false,
    );
    expect(
      buyLabelSchema.safeParse({ orderId: "1", packageId: String(TOO_BIG) })
        .success,
    ).toBe(false);
    expect(buyLabelSchema.safeParse({ orderId: String(TOO_BIG) }).success).toBe(
      false,
    );
    expect(
      packageIdSchema.safeParse({ packageId: String(TOO_BIG) }).success,
    ).toBe(false);
    expect(buyOneLabelSchema.safeParse({ orderId: TOO_BIG }).success).toBe(
      false,
    );
    expect(buyOneLabelSchema.safeParse({ orderId: 2147483647 }).success).toBe(
      true,
    );
    expect(
      setFulfillmentFormSchema.safeParse({
        orderId: String(TOO_BIG),
        to: "shipped",
      }).success,
    ).toBe(false);
  });

  it("refuses a too-big id in a bulk list or bulk package", () => {
    expect(orderIdsSchema.safeParse([1, TOO_BIG]).success).toBe(false);
    expect(orderIdsSchema.safeParse([2147483647]).success).toBe(true);
    expect(
      bulkPackageSchema.safeParse({ orderIds: [1], packageId: TOO_BIG })
        .success,
    ).toBe(false);
    expect(
      bulkPackageSchema.safeParse({ orderIds: [1], packageId: 2147483647 })
        .success,
    ).toBe(true);
  });
});
