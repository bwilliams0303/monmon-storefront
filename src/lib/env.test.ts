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

/** What a deployed stage looks like: https everywhere, a Neon-style database URL, no S3 emulator. */
const deployedBase = {
  DATABASE_URL: "postgresql://user:pass@ep-quiet-123.us-west-2.aws.neon.tech/monmon?sslmode=require",
  NEXT_PUBLIC_SITE_URL: "https://wearmonmon.com",
  COGNITO_DOMAIN: "https://monmon.auth.us-west-2.amazoncognito.com",
};

const original = { ...process.env };

function setEnv(overrides: Record<string, string | undefined> = {}) {
  for (const key of [...Object.keys(validEnv), "S3_ENDPOINT", "APP_STAGE", "PAYMENTS_TEST_MODE", "SUPPORT_INBOX_EMAIL", "TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY", "CONTACT_LIMIT_PER_IP"])
    delete process.env[key];
  const deployed = overrides.APP_STAGE === "staging" || overrides.APP_STAGE === "production";
  for (const [key, value] of Object.entries({ ...validEnv, ...(deployed ? deployedBase : {}), ...overrides })) {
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

  describe("stage-aware keys", () => {
    const test = { STRIPE_SECRET_KEY: "sk_test_abc123", SHIPPO_API_TOKEN: "shippo_test_abc123" };
    const live = { STRIPE_SECRET_KEY: "sk_live_abc123", SHIPPO_API_TOKEN: "shippo_live_abc123" };

    it("defaults APP_STAGE to development when unset", () => {
      expect(env().APP_STAGE).toBe("development");
    });

    it("rejects an unknown APP_STAGE", () => {
      setEnv({ APP_STAGE: "prod" });
      expect(() => env()).toThrow(/APP_STAGE/);
    });

    it("accepts live keys in production", () => {
      setEnv({ APP_STAGE: "production", ...live });
      expect(env().APP_STAGE).toBe("production");
    });

    it("accepts a restricted live Stripe key in production and refuses a restricted test one", () => {
      setEnv({ APP_STAGE: "production", ...live, STRIPE_SECRET_KEY: "rk_live_abc123" });
      expect(env().APP_STAGE).toBe("production");
      setEnv({ APP_STAGE: "production", ...live, STRIPE_SECRET_KEY: "rk_test_abc123" });
      expect(() => env()).toThrow(/STRIPE_SECRET_KEY: must start with sk_live_ or rk_live_/);
    });

    it("accepts a restricted test Stripe key in staging and refuses a restricted live one", () => {
      setEnv({ APP_STAGE: "staging", ...test, STRIPE_SECRET_KEY: "rk_test_abc123" });
      expect(env().APP_STAGE).toBe("staging");
      setEnv({ APP_STAGE: "staging", ...test, STRIPE_SECRET_KEY: "rk_live_abc123" });
      expect(() => env()).toThrow(/STRIPE_SECRET_KEY: must start with sk_test_ or rk_test_/);
    });

    it("rejects a test Stripe key in production", () => {
      setEnv({ APP_STAGE: "production", ...live, STRIPE_SECRET_KEY: "sk_test_abc123" });
      expect(() => env()).toThrow(
        /STRIPE_SECRET_KEY: must start with sk_live_ or rk_live_ when APP_STAGE is production/,
      );
    });

    it("rejects a test Shippo token in production", () => {
      setEnv({ APP_STAGE: "production", ...live, SHIPPO_API_TOKEN: "shippo_test_abc123" });
      expect(() => env()).toThrow(
        /SHIPPO_API_TOKEN: must start with shippo_live_ when APP_STAGE is production/,
      );
    });

    it("accepts test keys in staging and development", () => {
      setEnv({ APP_STAGE: "staging", ...test });
      expect(env().APP_STAGE).toBe("staging");
      setEnv({ APP_STAGE: "development", ...test });
      expect(env().APP_STAGE).toBe("development");
    });

    it("rejects a live Stripe key in staging", () => {
      setEnv({ APP_STAGE: "staging", STRIPE_SECRET_KEY: "sk_live_abc123" });
      expect(() => env()).toThrow(
        /STRIPE_SECRET_KEY: must start with sk_test_ or rk_test_ when APP_STAGE is staging/,
      );
    });

    it("rejects a live Shippo token in staging", () => {
      setEnv({ APP_STAGE: "staging", SHIPPO_API_TOKEN: "shippo_live_abc123" });
      expect(() => env()).toThrow(
        /SHIPPO_API_TOKEN: must start with shippo_test_ when APP_STAGE is staging/,
      );
    });

    it("treats an unset stage like development: live keys are rejected", () => {
      setEnv({ STRIPE_SECRET_KEY: "sk_live_abc123" });
      expect(() => env()).toThrow(/sk_test_ or rk_test_ when APP_STAGE is development/);
      setEnv({ SHIPPO_API_TOKEN: "shippo_live_abc123" });
      expect(() => env()).toThrow(/SHIPPO_API_TOKEN/);
    });

    describe("https on deployed stages", () => {
      const stages = ["staging", "production"] as const;
      const keys = (stage: string) => (stage === "production" ? live : test);

      it("accepts a Neon-style https setup, with and without sslmode", () => {
        for (const stage of stages) {
          setEnv({ APP_STAGE: stage, ...keys(stage) });
          expect(env().APP_STAGE).toBe(stage);
          setEnv({
            APP_STAGE: stage,
            ...keys(stage),
            DATABASE_URL: "postgresql://user:pass@ep-quiet-123.neon.tech/monmon",
          });
          expect(env().APP_STAGE).toBe(stage);
        }
      });

      it("rejects an http site URL, image CDN URL or Cognito domain", () => {
        for (const stage of stages) {
          setEnv({ APP_STAGE: stage, ...keys(stage), NEXT_PUBLIC_SITE_URL: "http://wearmonmon.com" });
          expect(() => env()).toThrow(/NEXT_PUBLIC_SITE_URL: must be an https:\/\/ URL/);
          setEnv({ APP_STAGE: stage, ...keys(stage), IMAGES_CDN_URL: "http://cdn.example.com" });
          expect(() => env()).toThrow(/IMAGES_CDN_URL: must be an https:\/\/ URL/);
          setEnv({ APP_STAGE: stage, ...keys(stage), COGNITO_DOMAIN: "http://monmon.auth.example.com" });
          expect(() => env()).toThrow(/COGNITO_DOMAIN: must be an https:\/\/ URL/);
          setEnv({ APP_STAGE: stage, ...keys(stage), COGNITO_DOMAIN: "monmon.auth.example.com" });
          expect(() => env()).toThrow(/COGNITO_DOMAIN/);
        }
      });

      it("rejects the local S3 emulator endpoint", () => {
        setEnv({ APP_STAGE: "staging", ...test, S3_ENDPOINT: "http://localhost:9090" });
        expect(() => env()).toThrow(/S3_ENDPOINT: must not be set/);
      });

      it("rejects a local database and sslmode opt-outs", () => {
        setEnv({ APP_STAGE: "staging", ...test, DATABASE_URL: "postgres://u:p@localhost:5432/monmon" });
        expect(() => env()).toThrow(/DATABASE_URL: must not point at a local database/);
        for (const mode of ["disable", "allow", "prefer"]) {
          setEnv({
            APP_STAGE: "staging",
            ...test,
            DATABASE_URL: `postgresql://u:p@ep-1.neon.tech/monmon?sslmode=${mode}`,
          });
          expect(() => env()).toThrow(/DATABASE_URL: must not use sslmode/);
        }
      });

      it("leaves local development on http and localhost", () => {
        setEnv({ APP_STAGE: "development", ...test, S3_ENDPOINT: "http://localhost:9090" });
        expect(env().NEXT_PUBLIC_SITE_URL).toBe("http://localhost:3000");
      });
    });

    describe("PAYMENTS_TEST_MODE (production on test keys)", () => {
      it("accepts test keys in production when it is true", () => {
        setEnv({ APP_STAGE: "production", PAYMENTS_TEST_MODE: "true", ...test });
        expect(env().APP_STAGE).toBe("production");
        expect(env().PAYMENTS_TEST_MODE).toBe(true);
      });

      it("refuses live keys in production when it is true, naming the variable and mode", () => {
        setEnv({ APP_STAGE: "production", PAYMENTS_TEST_MODE: "true", ...test, STRIPE_SECRET_KEY: "sk_live_abc123" });
        expect(() => env()).toThrow(
          /STRIPE_SECRET_KEY: must start with sk_test_ or rk_test_ when APP_STAGE is production and PAYMENTS_TEST_MODE is true/,
        );
        setEnv({ APP_STAGE: "production", PAYMENTS_TEST_MODE: "true", ...test, SHIPPO_API_TOKEN: "shippo_live_abc123" });
        expect(() => env()).toThrow(
          /SHIPPO_API_TOKEN: must start with shippo_test_ when APP_STAGE is production and PAYMENTS_TEST_MODE is true/,
        );
      });

      it("still requires live keys in production when it is unset or false", () => {
        for (const flag of [undefined, "false"]) {
          setEnv({ APP_STAGE: "production", PAYMENTS_TEST_MODE: flag, ...test });
          expect(() => env()).toThrow(/sk_live_ or rk_live_ when APP_STAGE is production/);
          setEnv({ APP_STAGE: "production", PAYMENTS_TEST_MODE: flag, ...live });
          expect(env().PAYMENTS_TEST_MODE).toBe(false);
        }
      });

      it("does not loosen or change staging and development", () => {
        for (const stage of ["staging", "development"]) {
          setEnv({ APP_STAGE: stage, PAYMENTS_TEST_MODE: "true", ...test });
          expect(env().APP_STAGE).toBe(stage);
          setEnv({ APP_STAGE: stage, PAYMENTS_TEST_MODE: "true", ...live });
          expect(() => env()).toThrow(new RegExp(`sk_test_ or rk_test_ when APP_STAGE is ${stage}`));
        }
      });

      it("rejects a value that is not true or false", () => {
        setEnv({ APP_STAGE: "production", PAYMENTS_TEST_MODE: "yes", ...live });
        expect(() => env()).toThrow(/PAYMENTS_TEST_MODE/);
      });
    });

    it("rejects an unrecognized key prefix", () => {
      // A publishable key pasted by mistake: live mode, but not a secret key.
      setEnv({ APP_STAGE: "production", ...live, STRIPE_SECRET_KEY: "pk_live_abc123" });
      expect(() => env()).toThrow(/STRIPE_SECRET_KEY/);
    });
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

  it("treats the contact-form settings as optional, and a blank value as unset", () => {
    setEnv({ SUPPORT_INBOX_EMAIL: "", TURNSTILE_SITE_KEY: "", TURNSTILE_SECRET_KEY: " " });
    expect(env()).toMatchObject({ SUPPORT_INBOX_EMAIL: undefined, TURNSTILE_SITE_KEY: undefined, TURNSTILE_SECRET_KEY: undefined });
  });

  it("reads the contact-form settings and rejects a malformed inbox address", () => {
    setEnv({ SUPPORT_INBOX_EMAIL: "support@example.com", CONTACT_LIMIT_PER_IP: "5/60" });
    expect(env()).toMatchObject({ SUPPORT_INBOX_EMAIL: "support@example.com", CONTACT_LIMIT_PER_IP: "5/60" });
    setEnv({ SUPPORT_INBOX_EMAIL: "not an email" });
    expect(() => env()).toThrow(/SUPPORT_INBOX_EMAIL/);
  });
});
