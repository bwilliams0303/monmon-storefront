import { paymentsEnvironment } from "./payments";
import { klaviyoListId } from "./newsletter";
import { databaseUrl, klaviyoPrivateKey, sentryDsn, stripeSecretKey } from "./secrets";

// Stripe cannot expire a Checkout Session sooner than 30 minutes, but stock is held
// for 15. This job expires sessions whose hold has lapsed and releases their holds. It also
// switches on discount codes whose start time has passed (thank-you codes start when the
// customer's cancel window ends). It also retries newsletter requests Klaviyo had not accepted (src/lib/newsletter/outbox.ts). Once an hour it deletes dead rows (src/jobs/cleanup.ts). The steps share the timeout below: each stops starting new work at its own deadline (src/jobs/expire-holds.ts), so keep that file's budget in step with it. Needs the database, Stripe and Klaviyo, set below.
// The handler must not import "server-only" modules (see src/jobs/expire-holds.ts).
export const expireHolds = new sst.aws.CronV2("ExpireHolds", {
  schedule: "rate(1 minute)",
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
