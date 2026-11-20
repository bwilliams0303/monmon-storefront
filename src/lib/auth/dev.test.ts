import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEV_NOT_ADMIN_COOKIE, DEV_SIGNED_OUT_COOKIE, devAuthEnabled, devSession, resetDevWarning } from "./dev";

const noCookies = { has: () => false };
const signedOut = { has: (name: string) => name === DEV_SIGNED_OUT_COOKIE };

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

    expect(devSession(noCookies)).toEqual({
      sub: "dev-dev@example.invalid",
      email: "dev@example.invalid",
      emailVerified: true,
      name: "Dev User",
      groups: [],
      identityProvider: "Cognito",
    });
    devSession(noCookies);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("DEV AUTH OVERRIDE ACTIVE");
  });

  it("DEV_AUTH_ADMIN=true adds the admin group as a Google user (the allow-list still applies elsewhere)", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("DEV_AUTH_ADMIN", "true");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(devSession(noCookies)).toMatchObject({ groups: ["admin"], identityProvider: "Google" });
  });

  it("is IGNORED in production, whatever else is set", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DEV_AUTH_ADMIN", "true");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(devSession(noCookies)).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it("is ignored under test and when NODE_ENV is anything but development", () => {
    for (const nodeEnv of ["test", "production", "staging", ""]) {
      vi.stubEnv("NODE_ENV", nodeEnv);
      expect(devSession(noCookies), nodeEnv).toBeNull();
    }
  });

  it("is ignored on a deployed stage, even under NODE_ENV=development on a localhost URL", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("DEV_AUTH_ADMIN", "true");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const stage of ["staging", "production"]) {
      vi.stubEnv("APP_STAGE", stage);
      expect(devSession(noCookies), stage).toBeNull();
      expect(devAuthEnabled(), stage).toBe(false);
    }
    expect(warn).not.toHaveBeenCalled();
    vi.stubEnv("APP_STAGE", "development");
    expect(devSession(noCookies)).not.toBeNull();
  });

  it("is never active in a production build whatever the stage, site URL or admin flag", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DEV_AUTH_ADMIN", "true");
    for (const stage of ["development", "staging", "production", ""]) {
      vi.stubEnv("APP_STAGE", stage);
      for (const url of ["http://localhost:3000", "https://wearmonmon.com", "https://staging.wearmonmon.com"]) {
        vi.stubEnv("NEXT_PUBLIC_SITE_URL", url);
        expect(devSession(noCookies), `${stage} ${url}`).toBeNull();
        expect(devAuthEnabled()).toBe(false);
      }
    }
  });

  it("the not-admin cookie only removes privileges: native sign-in, no groups, same email", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("DEV_AUTH_ADMIN", "true");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const notAdmin = { has: (name: string) => name === DEV_NOT_ADMIN_COOKIE };
    expect(devSession(notAdmin)).toMatchObject({ email: "dev@example.invalid", groups: [], identityProvider: "Cognito" });
    // ...and it grants nothing when the override is off.
    vi.stubEnv("DEV_AUTH_USER", "");
    expect(devSession(notAdmin)).toBeNull();
  });

  it("is ignored without DEV_AUTH_USER or with an invalid one", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("DEV_AUTH_USER", "");
    expect(devSession(noCookies)).toBeNull();
    vi.stubEnv("DEV_AUTH_USER", "not an email");
    expect(devSession(noCookies)).toBeNull();
  });

  it("is ignored when the site URL is not local, even in development", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://shop.example.com");
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(devSession(noCookies)).toBeNull();
  });

  it("is off for a browser that signed out, while the override itself stays enabled", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(devSession(signedOut)).toBeNull();
    expect(devAuthEnabled()).toBe(true);
  });

  it("devAuthEnabled is false wherever the override is ignored", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(devAuthEnabled()).toBe(false);
  });
});
