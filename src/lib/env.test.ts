import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { env, resetEnvCache } from "./env";

const validEnv = {
  DATABASE_URL: "postgres://user:pass@localhost:5432/monmon",
  STRIPE_SECRET_KEY: "sk_test_abc123",
  STRIPE_WEBHOOK_SECRET: "whsec_abc123",
  AWS_REGION: "us-west-2",
  IMAGES_BUCKET: "monmon-images",
  IMAGES_CDN_URL: "https://cdn.example.com",
  SES_FROM_EMAIL: "shop@example.com",
  COGNITO_USER_POOL_ID: "us-west-2_abc123",
  COGNITO_CLIENT_ID: "client123",
  COGNITO_DOMAIN: "monmon.auth.us-west-2.amazoncognito.com",
  ADMIN_EMAILS: "owner@example.com",
  PASSWORD_RESET_SECRET: "test-password-reset-secret-0123456789",
  SHIPPO_API_TOKEN: "shippo_test_abc123",
  NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
};

const original = { ...process.env };

function setEnv(overrides: Record<string, string | undefined> = {}) {
  for (const key of [...Object.keys(validEnv), "S3_ENDPOINT"])
    delete process.env[key];
  for (const [key, value] of Object.entries({ ...validEnv, ...overrides })) {
    if (value !== undefined) process.env[key] = value;
  }
  resetEnvCache();
}

beforeEach(() => setEnv());

afterEach(() => {
  process.env = { ...original };
  resetEnvCache();
});

describe("env()", () => {
  it("parses a valid environment", () => {
    const parsed = env();
    expect(parsed.DATABASE_URL).toBe(validEnv.DATABASE_URL);
    expect(parsed.IMAGES_CDN_URL).toBe(validEnv.IMAGES_CDN_URL);
  });

  it("caches the parsed result", () => {
    expect(env()).toBe(env());
  });

  it("throws a clear error naming a missing variable", () => {
    setEnv({ DATABASE_URL: undefined });
    expect(() => env()).toThrow(/Invalid environment variables/);
    expect(() => env()).toThrow(/DATABASE_URL/);
  });

  it("rejects a non-URL for URL variables", () => {
    setEnv({ IMAGES_CDN_URL: "not a url" });
    expect(() => env()).toThrow(/IMAGES_CDN_URL/);
  });

  it("treats S3_ENDPOINT as optional and validates it when set", () => {
    expect(env().S3_ENDPOINT).toBeUndefined();
    setEnv({ S3_ENDPOINT: "http://localhost:9090" });
    expect(env().S3_ENDPOINT).toBe("http://localhost:9090");
    setEnv({ S3_ENDPOINT: "not a url" });
    expect(() => env()).toThrow(/S3_ENDPOINT/);
  });

  it("rejects a live Stripe key", () => {
    setEnv({ STRIPE_SECRET_KEY: "sk_live_abc123" });
    expect(() => env()).toThrow(/STRIPE_SECRET_KEY/);
    expect(() => env()).toThrow(/sk_test_/);
  });

  it("rejects a non-test Shippo token", () => {
    setEnv({ SHIPPO_API_TOKEN: "shippo_live_abc123" });
    expect(() => env()).toThrow(/SHIPPO_API_TOKEN/);
  });

  it("requires PASSWORD_RESET_SECRET to be at least 32 characters", () => {
    setEnv({ PASSWORD_RESET_SECRET: undefined });
    expect(() => env()).toThrow(/PASSWORD_RESET_SECRET/);
    setEnv({ PASSWORD_RESET_SECRET: "too-short" });
    expect(() => env()).toThrow(/PASSWORD_RESET_SECRET/);
    setEnv({ PASSWORD_RESET_SECRET: "x".repeat(32) });
    expect(env().PASSWORD_RESET_SECRET).toHaveLength(32);
  });

  it("strips trailing slashes from COGNITO_DOMAIN", () => {
    setEnv({ COGNITO_DOMAIN: "https://monmon.auth.us-west-2.amazoncognito.com//" });
    expect(env().COGNITO_DOMAIN).toBe("https://monmon.auth.us-west-2.amazoncognito.com");
  });

  it("parses ADMIN_EMAILS into trimmed lowercase entries", () => {
    setEnv({ ADMIN_EMAILS: " Owner@Example.com , second@example.com,, " });
    expect(env().ADMIN_EMAILS).toEqual([
      "owner@example.com",
      "second@example.com",
    ]);
  });
});
