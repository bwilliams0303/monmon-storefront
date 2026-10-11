import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { devSession, resetDevWarning } from "./dev";

describe("devSession (dev-only auth override)", () => {
  beforeEach(() => {
    resetDevWarning();
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
    vi.stubEnv("DEV_AUTH_USER", "Dev@Example.invalid");
    vi.stubEnv("DEV_AUTH_ADMIN", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("signs in as the dev user under `next dev`, and warns loudly once", () => {
    vi.stubEnv("NODE_ENV", "development");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    expect(devSession()).toEqual({
      sub: "dev-dev@example.invalid",
      email: "dev@example.invalid",
      emailVerified: true,
      name: "Dev User",
      groups: [],
      identityProvider: "Cognito",
    });
    devSession();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("DEV AUTH OVERRIDE ACTIVE");
  });

  it("DEV_AUTH_ADMIN=true adds the admin group as a Google user (the allow-list still applies elsewhere)", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("DEV_AUTH_ADMIN", "true");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(devSession()).toMatchObject({ groups: ["admin"], identityProvider: "Google" });
  });

  it("is IGNORED in production, whatever else is set", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DEV_AUTH_ADMIN", "true");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(devSession()).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it("is ignored under test and when NODE_ENV is anything but development", () => {
    for (const nodeEnv of ["test", "production", "staging", ""]) {
      vi.stubEnv("NODE_ENV", nodeEnv);
      expect(devSession(), nodeEnv).toBeNull();
    }
  });

  it("is ignored without DEV_AUTH_USER or with an invalid one", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("DEV_AUTH_USER", "");
    expect(devSession()).toBeNull();
    vi.stubEnv("DEV_AUTH_USER", "not an email");
    expect(devSession()).toBeNull();
  });

  it("is ignored when the site URL is not local, even in development", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://shop.example.com");
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(devSession()).toBeNull();
  });
});
