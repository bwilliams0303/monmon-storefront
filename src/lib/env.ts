import "server-only";
import { z } from "zod";
import { appStageSchema, checkKeyForStage, paymentsTestModeSchema } from "./stage";

/** `KEY=` in an env file arrives as "", which should mean "not set". */
const blankToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const fields = z.object({
  /** Set by SST on deploy (`$app.stage`); unset means local development. */
  APP_STAGE: appStageSchema,
  /**
   * "true" while production runs on Stripe/Shippo test keys (set from infra/payments.ts;
   * the store is closed to the public meanwhile). Has no effect on the key rules in other stages.
   */
  PAYMENTS_TEST_MODE: paymentsTestModeSchema,

  // Database
  DATABASE_URL: z.string().min(1),

  // Stripe (sk_live_ or rk_live_ only in production without PAYMENTS_TEST_MODE, otherwise sk_test_ or rk_test_; checked below)
  STRIPE_SECRET_KEY: z.string().min(1),
  STRIPE_WEBHOOK_SECRET: z.string().min(1),

  // AWS image storage
  AWS_REGION: z.string().min(1),
  IMAGES_BUCKET: z.string().min(1),
  IMAGES_CDN_URL: z.url(),
  /** Local S3 emulator only (path-style addressing). Leave unset for real AWS. */
  S3_ENDPOINT: z.url().optional(),

  /**
   * Product videos (src/lib/videos): the IAM role MediaConvert assumes (infra/web.ts). Not a secret.
   * Needed only on deployed stages, where MediaConvert converts the videos.
   */
  VIDEO_MEDIACONVERT_ROLE_ARN: z.preprocess(blankToUndefined, z.string().optional()),

  // Email (SES)
  SES_FROM_EMAIL: z.string().min(1),

  // Auth (Cognito hosted login)
  COGNITO_USER_POOL_ID: z.string().min(1),
  COGNITO_CLIENT_ID: z.string().min(1),
  /** Full hosted UI URL, e.g. https://monmonweb-production.auth.us-west-2.amazoncognito.com */
  COGNITO_DOMAIN: z
    .string()
    .min(1)
    .transform((value) => value.replace(/\/+$/, "")),
  ADMIN_EMAILS: z
    .string()
    .min(1)
    .transform((value) =>
      value
        .split(",")
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean),
    ),

  /**
   * Despite the name, a general server HMAC key. It keys password-reset codes (src/lib/auth/password-reset),
   * every rate-limit hash (src/lib/rate-limit), the checkout hold client hash, the contact-form token
   * (src/lib/support/token.ts), the welcome-offer email hash (src/lib/welcome) and, through infra/edge.ts,
   * the CloudFront origin-lock header. Rotating it resets all of these at once.
   */
  PASSWORD_RESET_SECRET: z.string().min(32, "must be at least 32 characters"),

  // Shipping (Shippo; shippo_live_ only in production without PAYMENTS_TEST_MODE, otherwise shippo_test_)
  SHIPPO_API_TOKEN: z.string().min(1),

  // Contact form (src/lib/support). All optional: a blank value counts as unset.
  /** Where contact-form messages are emailed (server-only, never shown on the site). Required in deployed stages. */
  SUPPORT_INBOX_EMAIL: z.preprocess(blankToUndefined, z.email().optional()),
  /** Cloudflare Turnstile. The CAPTCHA turns on only when both are set. The site key is read at runtime. */
  TURNSTILE_SITE_KEY: z.preprocess(blankToUndefined, z.string().optional()),
  TURNSTILE_SECRET_KEY: z.preprocess(blankToUndefined, z.string().optional()),
  /** Rate-limit overrides as "count/minutes", e.g. "5/60". Invalid values fall back to the defaults. */
  CONTACT_LIMIT_PER_IP: z.string().optional(),
  CONTACT_LIMIT_PER_EMAIL: z.string().optional(),
  CONTACT_LIMIT_GLOBAL: z.string().optional(),

  // Newsletter (Klaviyo holds the list, src/lib/newsletter). Both optional: without them, sign-ups are only logged.
  KLAVIYO_PRIVATE_KEY: z.preprocess(blankToUndefined, z.string().optional()),
  /** Testing list Ym3pgi on development and staging, TRuLpg on production (infra/newsletter.ts). */
  KLAVIYO_LIST_ID: z.preprocess(blankToUndefined, z.string().optional()),

  // Sentry (src/lib/monitoring). Optional: blank or missing means Sentry is off. The Sentry setup reads
  // process.env itself (it must work when the rest of the environment is invalid); these are listed so
  // the variables are documented in one place.
  SENTRY_DSN: z.preprocess(blankToUndefined, z.string().optional()),
  NEXT_PUBLIC_SENTRY_DSN: z.preprocess(blankToUndefined, z.string().optional()),

  // Site
  NEXT_PUBLIC_SITE_URL: z.url(),
});

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Deployed stages (staging, production) talk https only: refuse a plain-http or local setting. */
function checkHttpsForDeployedStage(value: z.infer<typeof fields>, ctx: z.RefinementCtx) {
  if (value.APP_STAGE === "development") return;
  const issue = (path: string, message: string) =>
    ctx.addIssue({ code: "custom", path: [path], message: `${message} when APP_STAGE is ${value.APP_STAGE}` });

  for (const name of ["NEXT_PUBLIC_SITE_URL", "IMAGES_CDN_URL"] as const) {
    if (!value[name].startsWith("https://")) issue(name, "must be an https:// URL");
  }
  // infra/auth.ts passes Cognito's full hosted UI URL.
  if (!value.COGNITO_DOMAIN.startsWith("https://")) issue("COGNITO_DOMAIN", "must be an https:// URL");
  // The local S3 emulator is plain http; real AWS needs no override.
  if (value.S3_ENDPOINT) issue("S3_ENDPOINT", "must not be set (it is only for the local S3 emulator)");

  // Neon URLs carry sslmode=require, but the driver encrypts through a wss tunnel whatever the
  // URL says, so only an explicit opt-out or a local host is refused (src/lib/db/connect.ts).
  try {
    const url = new URL(value.DATABASE_URL);
    if (LOCAL_HOSTS.has(url.hostname)) issue("DATABASE_URL", "must not point at a local database");
    const sslmode = url.searchParams.get("sslmode");
    if (sslmode && ["disable", "allow", "prefer"].includes(sslmode)) {
      issue("DATABASE_URL", `must not use sslmode=${sslmode}`);
    }
  } catch {
    issue("DATABASE_URL", "must be a valid connection URL");
  }
}

const schema = fields.superRefine((value, ctx) => {
  checkHttpsForDeployedStage(value, ctx);
  const testMode = value.PAYMENTS_TEST_MODE;
  checkKeyForStage(ctx, value.APP_STAGE, "stripe", "STRIPE_SECRET_KEY", value.STRIPE_SECRET_KEY, testMode);
  checkKeyForStage(ctx, value.APP_STAGE, "shippo", "SHIPPO_API_TOKEN", value.SHIPPO_API_TOKEN, testMode);
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

/**
 * Returns the validated server environment. Validation is lazy (first call)
 * so builds and type checks succeed without secrets present.
 */
export function env(): Env {
  if (cached) return cached;

  const result = schema.safeParse(process.env);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment variables:\n${problems}`);
  }

  cached = result.data;
  return cached;
}

/** Test helper: clears the cached env so the next call re-validates. */
export function resetEnvCache(): void {
  cached = undefined;
}
