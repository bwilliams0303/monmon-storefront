import { describe, expect, it } from "vitest";
import { INT4_MAX, checkboxSchema, int4Id, int4IdFromString, int4Number } from "./ids";

describe("int4Id", () => {
  it("accepts 1, numeric strings and the int4 maximum", () => {
    expect(int4Id.parse(1)).toBe(1);
    expect(int4Id.parse("7")).toBe(7);
    expect(int4Id.parse(2147483647)).toBe(INT4_MAX);
  });

  it.each([0, -1, 1.5, 2147483648, "abc", "", "1.5", NaN])("refuses %s", (value) => {
    expect(int4Id.safeParse(value).success).toBe(false);
  });
});

describe("int4Number", () => {
  it("accepts numbers in range", () => {
    expect(int4Number.parse(1)).toBe(1);
    expect(int4Number.parse(INT4_MAX)).toBe(INT4_MAX);
  });

  it.each([0, -1, 1.5, 2147483648, "5", "abc"])("refuses %s", (value) => {
    expect(int4Number.safeParse(value).success).toBe(false);
  });
});

describe("int4IdFromString", () => {
  const schema = int4IdFromString("bad id");

  it("accepts plain digits up to the maximum", () => {
    expect(schema.parse("1")).toBe(1);
    expect(schema.parse("2147483647")).toBe(INT4_MAX);
  });

  it.each(["0", "-1", "1.5", "2147483648", "9999999999", "01", " 1", "abc", ""])(
    "refuses %s",
    (value) => {
      const result = schema.safeParse(value);
      expect(result.success).toBe(false);
      if (!result.success) expect(result.error.issues[0]?.message).toBe("bad id");
    },
  );

  it("refuses non-strings", () => {
    expect(int4IdFromString().safeParse(5).success).toBe(false);
  });
});

describe("checkboxSchema", () => {
  it('is true for "on" and "true"', () => {
    expect(checkboxSchema.parse("on")).toBe(true);
    expect(checkboxSchema.parse("true")).toBe(true);
  });

  it.each([undefined, null, "", "off", "false", "yes", "1", true, false])(
    "is false for %s",
    (value) => {
      expect(checkboxSchema.parse(value)).toBe(false);
    },
  );
});
