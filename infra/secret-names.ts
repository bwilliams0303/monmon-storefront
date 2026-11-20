// Which secrets each Lambda function reads from Parameter Store at cold start. Plain TypeScript with
// no SST globals so tests can import it. A new secret goes here and in infra/parameters.ts, never in
// a function's `environment`.
export const WEB_SECRETS = [
  "DATABASE_URL",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "SHIPPO_API_TOKEN",
  "KLAVIYO_PRIVATE_KEY",
  "PASSWORD_RESET_SECRET",
  "ORIGIN_VERIFY_SECRET",
  "ADMIN_EMAILS",
  // The admin's "Refresh now" runs the Instagram sync on the web server.
  "INSTAGRAM_ACCESS_TOKEN",
] as const;
export const JOB_SECRETS = ["DATABASE_URL", "STRIPE_SECRET_KEY", "KLAVIYO_PRIVATE_KEY"] as const;
export const INSTAGRAM_SECRETS = ["DATABASE_URL", "PASSWORD_RESET_SECRET", "INSTAGRAM_ACCESS_TOKEN"] as const;
export const AUTH_TRIGGER_SECRETS = ["ADMIN_EMAILS"] as const;

export type SecretName = (typeof WEB_SECRETS)[number];
