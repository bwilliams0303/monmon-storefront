import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ secret: "test-password-reset-secret-0123456789" }));
vi.mock("@/lib/env", () => ({ env: () => ({ PASSWORD_RESET_SECRET: mocks.secret }) }));

import { checkFormToken, issueFormToken } from "./token";

const NOW = 1_800_000_000_000;

beforeEach(() => {
  mocks.secret = "test-password-reset-secret-0123456789";
});

describe("form token", () => {
  it("is accepted after the minimum time", () => {
    expect(checkFormToken(issueFormToken(NOW), NOW + 3000)).toBe("ok");
    expect(checkFormToken(issueFormToken(NOW), NOW + 60 * 60 * 1000)).toBe("ok");
  });

  it("is too fast before the minimum time", () => {
    expect(checkFormToken(issueFormToken(NOW), NOW + 2999)).toBe("too_fast");
    expect(checkFormToken(issueFormToken(NOW), NOW)).toBe("too_fast");
  });

  it("expires after 24 hours", () => {
    expect(checkFormToken(issueFormToken(NOW), NOW + 24 * 3600 * 1000)).toBe("ok");
    expect(checkFormToken(issueFormToken(NOW), NOW + 24 * 3600 * 1000 + 1000)).toBe("expired");
  });

  it("rejects missing, malformed, tampered and future tokens", () => {
    const token = issueFormToken(NOW);
    const [stamp, mac] = token.split(".");
    expect(checkFormToken(undefined, NOW + 5000)).toBe("invalid");
    expect(checkFormToken("", NOW + 5000)).toBe("invalid");
    expect(checkFormToken("garbage", NOW + 5000)).toBe("invalid");
    expect(checkFormToken(`${Number(stamp) - 100000}.${mac}`, NOW + 5000)).toBe("invalid");
    expect(checkFormToken(`${stamp}.${"0".repeat(64)}`, NOW + 5000)).toBe("invalid");
    expect(checkFormToken(token, NOW - 5000)).toBe("invalid");
  });

  it("is bound to the secret", () => {
    const token = issueFormToken(NOW);
    mocks.secret = "another-secret-another-secret-0123456789";
    expect(checkFormToken(token, NOW + 5000)).toBe("invalid");
  });
});
