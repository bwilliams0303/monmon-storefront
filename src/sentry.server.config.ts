// Starts Sentry in the Next.js server (Node.js, which is also where src/proxy.ts runs: Next 16 proxies
// default to the Node.js runtime and this app has no Edge routes). Loaded by src/instrumentation.ts.
// Errors do not reach Sentry through the SDK's own request hooks; src/lib/monitoring/vendor.ts sends
// each redacted report, so Sentry and CloudWatch see the same data and nothing arrives twice.
import { init } from "@sentry/nextjs";
import { serverSentryOptions, sentryDsn, sentryStage } from "@/lib/monitoring/sentry-options";

const dsn = sentryDsn(process.env.SENTRY_DSN);

if (dsn) {
  init({
    ...serverSentryOptions({
      dsn,
      stage: sentryStage(process.env.APP_STAGE),
      release: process.env.NEXT_PUBLIC_SENTRY_RELEASE,
    }),
  });
}
