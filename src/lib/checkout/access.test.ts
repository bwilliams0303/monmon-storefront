import { afterEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/lib/auth/session";

vi.mock("@/lib/auth/config", () => ({ authConfig: () => ({ adminEmails: ["owner@example.com"] }) }));

import { checkoutAllowedFor } from "./access";

const admin: Session = {
  sub: "1",
  email: "Owner@Example.com",
  emailVerified: true,
  name: null,
  groups: ["admin"],
  identityProvider: "Google",
};
const customer: Session = { ...admin, sub: "2", email: "shopper@example.com", groups: [] };

function withEnv(vars: Record<string, string>) {
  vi.unstubAllEnvs();
  for (const key of ["APP_STAGE", "STORE_CLOSED", "PAYMENTS_TEST_MODE"]) vi.stubEnv(key, undefined);
  for (const [key, value] of Object.entries(vars)) vi.stubEnv(key, value);
}

afterEach(() => vi.unstubAllEnvs());

describe("checkoutAllowedFor", () => {
  it("lets everyone in when the store is open", () => {
    withEnv({ APP_STAGE: "production" });
    expect(checkoutAllowedFor(null)).toBe(true);
    expect(checkoutAllowedFor(customer)).toBe(true);
    expect(checkoutAllowedFor(admin)).toBe(true);
  });

  it("lets only admins in while the store is closed", () => {
    withEnv({ APP_STAGE: "production", STORE_CLOSED: "true" });
    expect(checkoutAllowedFor(null)).toBe(false);
    expect(checkoutAllowedFor(customer)).toBe(false);
    expect(checkoutAllowedFor(admin)).toBe(true);
  });

  it("applies the full admin rule: group, allow-list, Google and verified email", () => {
    withEnv({ APP_STAGE: "production", STORE_CLOSED: "true" });
    expect(checkoutAllowedFor({ ...admin, groups: [] })).toBe(false);
    expect(checkoutAllowedFor({ ...admin, email: "other@example.com" })).toBe(false);
    expect(checkoutAllowedFor({ ...admin, identityProvider: "Cognito" })).toBe(false);
    expect(checkoutAllowedFor({ ...admin, emailVerified: false })).toBe(false);
  });

  it("keeps production on sandbox keys closed to the public too", () => {
    withEnv({ APP_STAGE: "production", PAYMENTS_TEST_MODE: "true" });
    expect(checkoutAllowedFor(customer)).toBe(false);
    expect(checkoutAllowedFor(admin)).toBe(true);
  });

  it("never closes staging", () => {
    withEnv({ APP_STAGE: "staging", STORE_CLOSED: "true", PAYMENTS_TEST_MODE: "true" });
    expect(checkoutAllowedFor(null)).toBe(true);
  });
});
