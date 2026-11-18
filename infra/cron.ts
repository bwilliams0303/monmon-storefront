import { paymentsEnvironment } from "./payments";
import { klaviyoListId } from "./newsletter";
import { sentryDsn } from "./secrets";
import { JOB_SECRETS } from "./secret-names";
import { secretAccess } from "./parameters";

const secrets = secretAccess(JOB_SECRETS);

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
// Needs the database, Stripe and Klaviyo, read from Parameter Store at cold start (infra/parameters.ts).
// The handler must not import "server-only" modules (see src/jobs/expire-holds.ts).
export const expireHolds = new sst.aws.CronV2("ExpireHolds", {
  // Clock-aligned (:00, :15, :30, :45 UTC), not "rate(15 minutes)": the hourly clean-up and the
  // paid-without-order windows key off the clock minute. Keep it equal to JOB_SCHEDULE_EXPRESSION in
  // src/jobs/schedule.ts (this file cannot import it; src/jobs/schedule.test.ts checks).
  schedule: "cron(0/15 * * * ? *)",
  function: {
    handler: "src/jobs/expire-holds.handler",
    timeout: "50 seconds",
    permissions: [secrets.permission],
    environment: {
      APP_STAGE: $app.stage,
      ...paymentsEnvironment,
      ...secrets.environment,
      KLAVIYO_LIST_ID: klaviyoListId,
      // Sentry (src/jobs/sentry.ts). Empty means off.
      SENTRY_DSN: sentryDsn.value,
      SENTRY_RELEASE: process.env.GITHUB_SHA ?? "",
    },
  },
});
