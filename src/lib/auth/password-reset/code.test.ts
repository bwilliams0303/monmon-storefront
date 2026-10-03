import { beforeEach, describe, expect, it, vi } from "vitest";

const timingSafeEqualSpy = vi.hoisted(() => vi.fn());

vi.mock("node:crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:crypto")>();
  return {
    ...actual,
    timingSafeEqual: (a: NodeJS.ArrayBufferView, b: NodeJS.ArrayBufferView) => {
      timingSafeEqualSpy(a, b);
      return actual.timingSafeEqual(a, b);
    },
  };
});

import { CODE_LENGTH, codeMatches, generateCode, hashCode } from "./code";

const secret = "s".repeat(32);

beforeEach(() => timingSafeEqualSpy.mockClear());

describe("generateCode", () => {
  it("is always 8 digits, keeping leading zeros", () => {
    for (let i = 0; i < 200; i++) expect(generateCode()).toMatch(/^\d{8}$/);
    expect(CODE_LENGTH).toBe(8);
  });

  it("is not constant", () => {
    expect(new Set(Array.from({ length: 20 }, generateCode)).size).toBeGreaterThan(15);
  });
});

describe("hashCode / codeMatches", () => {
  it("is a 64 character hex HMAC, never the code itself", () => {
    const hash = hashCode(secret, "a@example.com", "12345678");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain("12345678");
  });

  it("depends on the secret, the email and the code", () => {
    const base = hashCode(secret, "a@example.com", "12345678");
    expect(hashCode("t".repeat(32), "a@example.com", "12345678")).not.toBe(base);
    expect(hashCode(secret, "b@example.com", "12345678")).not.toBe(base);
    expect(hashCode(secret, "a@example.com", "12345679")).not.toBe(base);
  });

  it("accepts the right code and rejects others", () => {
    const hash = hashCode(secret, "a@example.com", "12345678");
    expect(codeMatches(secret, "a@example.com", "12345678", hash)).toBe(true);
    expect(codeMatches(secret, "a@example.com", "12345679", hash)).toBe(false);
    expect(codeMatches(secret, "b@example.com", "12345678", hash)).toBe(false);
  });

  it("compares with timingSafeEqual", () => {
    const hash = hashCode(secret, "a@example.com", "12345678");
    codeMatches(secret, "a@example.com", "12345678", hash);
    expect(timingSafeEqualSpy).toHaveBeenCalledTimes(1);
  });

  it("never matches a blank or malformed stored hash", () => {
    expect(codeMatches(secret, "a@example.com", "12345678", "")).toBe(false);
    expect(codeMatches(secret, "a@example.com", "12345678", "not-hex")).toBe(false);
    expect(codeMatches(secret, "a@example.com", "12345678", "ab")).toBe(false);
  });
});
