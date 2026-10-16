import "server-only";
import { z } from "zod";
import { appStageSchema, checkKeyForStage, paymentsTestModeSchema } from "./stage";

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

  // Stripe (sk_live_ only in production without PAYMENTS_TEST_MODE, otherwise sk_test_; checked below)
  STRIPE_SECRET_KEY: z.string().min(1),
  STRIPE_WEBHOOK_SECRET: z.string().min(1),

  // AWS image storage
  AWS_REGION: z.string().min(1),
  IMAGES_BUCKET: z.string().min(1),
  IMAGES_CDN_URL: z.url(),
  /** Local S3 emulator only (path-style addressing). Leave unset for real AWS. */
  S3_ENDPOINT: z.url().optional(),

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

  /** Keys the HMAC of password-reset codes (src/lib/auth/password-reset). */
  PASSWORD_RESET_SECRET: z.string().min(32, "must be at least 32 characters"),

  // Shipping (Shippo; shippo_live_ only in production without PAYMENTS_TEST_MODE, otherwise shippo_test_)
  SHIPPO_API_TOKEN: z.string().min(1),

  // Site
  NEXT_PUBLIC_SITE_URL: z.url(),
});

const schema = fields.superRefine((value, ctx) => {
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
