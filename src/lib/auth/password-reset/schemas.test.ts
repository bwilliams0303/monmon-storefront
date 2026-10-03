import { describe, expect, it } from "vitest";
import { forgotSchema, resetSchema } from "./schemas";

const valid = { email: "a@example.com", code: "12345678", password: "Str0ng!pass", confirm: "Str0ng!pass" };

describe("forgotSchema", () => {
  it("trims the email and rejects bad ones", () => {
    expect(forgotSchema.parse({ email: "  a@example.com " }).email).toBe("a@example.com");
    expect(forgotSchema.safeParse({ email: "nope" }).success).toBe(false);
    expect(forgotSchema.safeParse({ email: "" }).success).toBe(false);
    expect(forgotSchema.safeParse({}).success).toBe(false);
    expect(forgotSchema.safeParse({ email: "a".repeat(250) + "@example.com" }).success).toBe(false);
  });
});

describe("resetSchema", () => {
  it("accepts a valid submission and tolerates spaces and dashes in the code", () => {
    expect(resetSchema.safeParse(valid).success).toBe(true);
    expect(resetSchema.parse({ ...valid, code: "1234 5678" }).code).toBe("12345678");
    expect(resetSchema.parse({ ...valid, code: " 1234-5678 " }).code).toBe("12345678");
  });

  it("rejects codes that are not 8 digits", () => {
    for (const code of ["", "1234567", "123456789", "abcdefgh", "1234567a"]) {
      expect(resetSchema.safeParse({ ...valid, code }).success).toBe(false);
    }
  });

  it("rejects short passwords and a mismatched confirmation", () => {
    expect(resetSchema.safeParse({ ...valid, password: "Ab1!", confirm: "Ab1!" }).success).toBe(false);
    const mismatch = resetSchema.safeParse({ ...valid, confirm: "different" });
    expect(mismatch.success).toBe(false);
    expect(mismatch.error?.issues[0]?.path).toEqual(["confirm"]);
  });
});
