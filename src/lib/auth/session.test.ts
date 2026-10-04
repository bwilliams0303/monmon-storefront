import { describe, expect, it } from "vitest";
import { isAdminSession, type Session } from "./session";

const ALLOW_LIST = ["owner@example.com", "second@example.com"];

function session(overrides: Partial<Session> = {}): Session {
  return {
    sub: "sub-1",
    email: "owner@example.com",
    emailVerified: true,
    name: null,
    groups: ["admin"],
    identityProvider: "Google",
    ...overrides,
  };
}

describe("isAdminSession: all three conditions must hold", () => {
  it("allows a Google user on the allow-list in the admin group", () => {
    expect(isAdminSession(session(), ALLOW_LIST)).toBe(true);
  });

  it("compares the email case-insensitively", () => {
    expect(isAdminSession(session({ email: "Owner@Example.COM" }), ALLOW_LIST)).toBe(true);
  });

  it("denies an admin-group user who did not sign in with Google", () => {
    expect(isAdminSession(session({ identityProvider: "Cognito" }), ALLOW_LIST)).toBe(false);
  });

  it("denies a Google admin-group user who is not on the allow-list", () => {
    expect(isAdminSession(session({ email: "stranger@example.com" }), ALLOW_LIST)).toBe(false);
  });

  it("denies an allow-listed Google user who is not in the admin group", () => {
    expect(isAdminSession(session({ groups: [] }), ALLOW_LIST)).toBe(false);
    expect(isAdminSession(session({ groups: ["customers"] }), ALLOW_LIST)).toBe(false);
  });

  it("denies when the email is not verified", () => {
    expect(isAdminSession(session({ emailVerified: false }), ALLOW_LIST)).toBe(false);
  });

  it("denies everyone when the allow-list is empty", () => {
    expect(isAdminSession(session(), [])).toBe(false);
  });

  it("does not match on a partial email", () => {
    expect(isAdminSession(session({ email: "wner@example.com" }), ALLOW_LIST)).toBe(false);
    expect(isAdminSession(session({ email: "owner@example.com.evil.test" }), ALLOW_LIST)).toBe(false);
  });
});
