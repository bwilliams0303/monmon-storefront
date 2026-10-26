import { describe, expect, it } from "vitest";
import { emailForDisplay, maskEmail } from "./mask-email";

describe("maskEmail", () => {
  it("keeps the first letter and the domain", () => {
    expect(maskEmail("pat.smith@example.com")).toBe("p***@example.com");
    expect(maskEmail("a@b.co")).toBe("a***@b.co");
  });

  it("never echoes something that is not an address", () => {
    expect(maskEmail("nonsense")).toBe("***");
    expect(maskEmail("@example.com")).toBe("***");
    expect(maskEmail("")).toBe("***");
  });
});

describe("emailForDisplay", () => {
  const id = "cs_test_abcdefghij1234";
  it("shows the full address only to the browser whose pending checkout is this session", () => {
    expect(emailForDisplay("pat@example.com", id, id)).toBe("pat@example.com");
  });

  it("masks it for any other browser or when the cookie is gone", () => {
    expect(emailForDisplay("pat@example.com", id, null)).toBe("p***@example.com");
    expect(emailForDisplay("pat@example.com", id, "cs_test_someoneelse123")).toBe("p***@example.com");
  });

  it("returns null when Stripe sent no email", () => {
    expect(emailForDisplay(null, id, id)).toBeNull();
    expect(emailForDisplay(undefined, id, id)).toBeNull();
  });
});
