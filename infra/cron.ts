import { paymentsEnvironment } from "./payments";
import { databaseUrl, stripeSecretKey } from "./secrets";

// Stripe cannot expire a Checkout Session sooner than 30 minutes, but stock is held
// for 15. This job expires sessions whose hold has lapsed and releases their holds. It also
// switches on discount codes whose start time has passed (thank-you codes start when the
// customer's cancel window ends). Both steps need only the database and Stripe, set below.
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
    },
  },
});
