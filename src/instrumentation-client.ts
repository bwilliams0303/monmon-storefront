// Runs in the browser before React hydrates. Catches unhandled errors and unhandled promise
// rejections; render errors come from src/app/error.tsx and global-error.tsx. Off without a DSN.
// Events go to this site's own /pulse route (src/app/pulse/route.ts), which forwards them to
// Sentry: the CSP allows connections to 'self' only, and ad blockers leave a neutral path alone.
import { init } from "@sentry/nextjs";
import { clientSentryOptions } from "@/lib/monitoring/sentry-client";
import { sentryDsn, sentryStage } from "@/lib/monitoring/sentry-options";

const dsn = sentryDsn(process.env.NEXT_PUBLIC_SENTRY_DSN);

if (dsn) {
  init(
    clientSentryOptions({
      dsn,
      stage: sentryStage(process.env.NEXT_PUBLIC_APP_STAGE),
      release: process.env.NEXT_PUBLIC_SENTRY_RELEASE,
    }),
  );
}
