import "server-only";
import { z } from "zod";

const schema = z.object({
  // Database
  DATABASE_URL: z.string().min(1),

  // Stripe (test mode only)
  STRIPE_SECRET_KEY: z
    .string()
    .startsWith("sk_test_", "must start with sk_test_ (test mode only)"),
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

  // Shipping (Shippo, test token only)
  SHIPPO_API_TOKEN: z
    .string()
    .startsWith("shippo_test_", "must start with shippo_test_ (test mode only)"),

  // Site
  NEXT_PUBLIC_SITE_URL: z.url(),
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
