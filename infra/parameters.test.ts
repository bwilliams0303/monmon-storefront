import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AUTH_TRIGGER_SECRETS, INSTAGRAM_SECRETS, JOB_SECRETS, WEB_SECRETS } from "./secret-names";

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
const web = read("./web.ts");
const cron = read("./cron.ts");
const auth = read("./auth.ts");
const parameters = read("./parameters.ts");
const secrets = read("./secrets.ts");
const storage = read("./storage.ts");

describe("secrets in Parameter Store", () => {
  it("keeps no secret in any function environment", () => {
    const banned = [
      "databaseUrl.value",
      "stripeSecretKey.value",
      "stripeWebhookSecret.value",
      "shippoApiToken.value",
      "klaviyoPrivateKey.value",
      "passwordResetSecret.value",
      "adminEmails.value",
      "instagramAccessToken.value",
      "ORIGIN_VERIFY_SECRET: originVerifySecret",
    ];
    for (const source of [web, cron, auth]) {
      for (const text of banned) expect(source).not.toContain(text);
    }
  });

  it("keeps the Sentry DSN a plain variable", () => {
    expect(web).toContain("SENTRY_DSN: sentryDsn.value");
    expect(web).toContain("NEXT_PUBLIC_SENTRY_DSN: sentryDsn.value");
  });

  it("gives each function exactly its secrets", () => {
    expect(web).toContain("secretAccess(WEB_SECRETS)");
    expect(cron).toContain("secretAccess(JOB_SECRETS)");
    expect(auth).toContain("secretAccess(AUTH_TRIGGER_SECRETS)");
    expect(cron).toContain("secretAccess(INSTAGRAM_SECRETS)");
    expect([...WEB_SECRETS]).toEqual([
      "DATABASE_URL",
      "STRIPE_SECRET_KEY",
      "STRIPE_WEBHOOK_SECRET",
      "SHIPPO_API_TOKEN",
      "KLAVIYO_PRIVATE_KEY",
      "PASSWORD_RESET_SECRET",
      "ORIGIN_VERIFY_SECRET",
      "ADMIN_EMAILS",
      "INSTAGRAM_ACCESS_TOKEN",
    ]);
    expect([...INSTAGRAM_SECRETS]).toEqual(["DATABASE_URL", "PASSWORD_RESET_SECRET", "INSTAGRAM_ACCESS_TOKEN"]);
    expect([...JOB_SECRETS]).toEqual(["DATABASE_URL", "STRIPE_SECRET_KEY", "KLAVIYO_PRIVATE_KEY"]);
    expect([...AUTH_TRIGGER_SECRETS]).toEqual(["ADMIN_EMAILS"]);
  });

  it("creates a parameter for every secret", () => {
    for (const name of WEB_SECRETS) expect(parameters).toMatch(new RegExp(`${name}:\\s*\\S`));
  });

  it("grants access per parameter, never by path", () => {
    expect(parameters).not.toContain("/*");
  });

  it("lets no secret be blank", () => {
    const declared = [...secrets.matchAll(/new sst\.Secret\("(\w+)",/g)].map((m) => m[1]);
    expect(declared).toEqual(["SentryDsn", "InstagramAccessToken"]);
  });

  it("gives the optional Instagram secret a non-blank placeholder the code treats as not set", () => {
    // Parameter Store cannot hold an empty value, so "not connected" is a placeholder, not "".
    expect(secrets).toContain('new sst.Secret("InstagramAccessToken", "not-set")');
    // Read as text: importing the sync module would pull the app's code into the infra type check.
    expect(read("../src/lib/social/instagram-sync.ts")).toContain('INSTAGRAM_TOKEN_PLACEHOLDER = "not-set"');
  });

  it("limits the Instagram function's and the web server's S3 writes for it to social/*", () => {
    expect(cron).toContain("resources: [socialWritePath]");
    expect(web).toContain("socialWritePath");
    expect(storage).toContain("/social/*");
    expect(cron).toContain('schedule: "cron(0 14 * * ? *)"');
    expect(cron).toContain('install: ["sharp"]');
  });
});
