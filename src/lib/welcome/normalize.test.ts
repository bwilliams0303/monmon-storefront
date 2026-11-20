import { describe, expect, it } from "vitest";
import { hashWelcomeEmail, normalizeEmailForWelcome } from "./normalize";

const SECRET = "s".repeat(40);

describe("normalizeEmailForWelcome", () => {
  it.each([
    ["  Pat@Example.COM ", "pat@example.com"],
    ["pat+shoes@example.com", "pat@example.com"],
    ["pat+a+b@example.com", "pat@example.com"],
    ["pat.smith@example.com", "pat.smith@example.com"], // dots matter outside Gmail
    ["Pat.Smith+tag@Gmail.com", "patsmith@gmail.com"],
    ["p.a.t@googlemail.com", "pat@gmail.com"],
    ["pat@googlemail.com", "pat@gmail.com"],
    ["pat+x@googlemail.com", "pat@gmail.com"],
    ["not-an-email", "not-an-email"],
  ])("%s becomes %s", (input, expected) => {
    expect(normalizeEmailForWelcome(input)).toBe(expected);
  });
});

describe("hashWelcomeEmail", () => {
  it("is the same for every spelling of one mailbox, and different for different people", () => {
    const a = hashWelcomeEmail("Pat.Smith+one@gmail.com", SECRET);
    expect(hashWelcomeEmail("patsmith@googlemail.com", SECRET)).toBe(a);
    expect(hashWelcomeEmail("other@gmail.com", SECRET)).not.toBe(a);
    expect(hashWelcomeEmail("patsmith@gmail.com", "t".repeat(40))).not.toBe(a);
  });

  it("is a 64-character hex string that does not contain the address", () => {
    const hash = hashWelcomeEmail("pat@example.com", SECRET);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain("pat");
  });
});
