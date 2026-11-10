// Runs in the browser before React hydrates. Turns on error reporting (off without a DSN): unhandled
// errors and promise rejections here, render errors from src/app/error.tsx and global-error.tsx.
// The Sentry SDK itself is downloaded only when the first error happens (browser-report.ts), and its
// events go to this site's own /pulse route (src/app/pulse/route.ts), which forwards them: the CSP
// allows connections to 'self' only, and ad blockers leave a neutral path alone.
import { configureBrowserSentry } from "@/lib/monitoring/browser-report";
import { sentryDsn, sentryStage } from "@/lib/monitoring/sentry-options";

const dsn = sentryDsn(process.env.NEXT_PUBLIC_SENTRY_DSN);

if (dsn) {
  configureBrowserSentry({
    dsn,
    stage: sentryStage(process.env.NEXT_PUBLIC_APP_STAGE),
    release: process.env.NEXT_PUBLIC_SENTRY_RELEASE,
  });
}
