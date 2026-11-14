import { paymentsEnvironment } from "./payments";
import { klaviyoListId } from "./newsletter";
import { databaseUrl, klaviyoPrivateKey, sentryDsn, stripeSecretKey } from "./secrets";

// The scheduled job (src/jobs/expire-holds.ts), every 15 minutes on every stage so the Neon database
// can sleep between runs (owner, 2026-11-13). Its steps:
// - Expires Checkout Sessions whose stock hold has lapsed and releases the holds. Stripe cannot
//   expire a session sooner than 30 minutes, but stock is held for only 15.
// - Switches on discount codes whose start time has passed (thank-you codes start when the
//   customer's cancel window ends).
// - Retries newsletter requests Klaviyo had not accepted (src/lib/newsletter/outbox.ts).
// - Reports paid Checkout Sessions that have no order (src/jobs/paid-without-order.ts).
// - In the first run of each hour, deletes dead rows (src/jobs/cleanup.ts).
// The steps share the timeout below: each stops starting new work at its own deadline
// (src/jobs/expire-holds.ts), so keep that file's budget in step with it.
// Needs the database, Stripe and Klaviyo, set below.
// The handler must not import "server-only" modules (see src/jobs/expire-holds.ts).
export const expireHolds = new sst.aws.CronV2("ExpireHolds", {
  // Clock-aligned (:00, :15, :30, :45 UTC), not "rate(15 minutes)": the hourly clean-up and the
  // paid-without-order windows key off the clock minute. Keep it equal to JOB_SCHEDULE_EXPRESSION in
  // src/jobs/schedule.ts (this file cannot import it; src/jobs/schedule.test.ts checks).
  schedule: "cron(0/15 * * * ? *)",
  function: {
    handler: "src/jobs/expire-holds.handler",
    timeout: "50 seconds",
    environment: {
      APP_STAGE: $app.stage,
      ...paymentsEnvironment,
      DATABASE_URL: databaseUrl.value,
      STRIPE_SECRET_KEY: stripeSecretKey.value,
      KLAVIYO_PRIVATE_KEY: klaviyoPrivateKey.value,
      KLAVIYO_LIST_ID: klaviyoListId,
      // Sentry (src/jobs/sentry.ts). Empty means off.
      SENTRY_DSN: sentryDsn.value,
      SENTRY_RELEASE: process.env.GITHUB_SHA ?? "",
    },
  },
});
