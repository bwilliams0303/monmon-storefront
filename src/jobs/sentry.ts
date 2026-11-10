// Sentry for the cron Lambda, which runs outside Next.js (see expire-holds.ts: no "server-only",
// no "@/" imports). Errors only: no OpenTelemetry, no auto-instrumentation, no traces.
import {
  dedupeIntegration,
  init,
  isInitialized,
  linkedErrorsIntegration,
  nodeContextIntegration,
} from "@sentry/node";
import { commonSentryOptions, sentryDsn, sentryStage } from "../lib/monitoring/sentry-options";

/** Starts Sentry once per Lambda container. Without a real DSN (SENTRY_DSN) it does nothing. */
export function initCronSentry(env: Record<string, string | undefined> = process.env): void {
  const dsn = sentryDsn(env.SENTRY_DSN);
  if (!dsn || isInitialized()) return;
  init({
    ...commonSentryOptions({ dsn, stage: sentryStage(env.APP_STAGE), release: env.SENTRY_RELEASE }),
    defaultIntegrations: false,
    integrations: [linkedErrorsIntegration(), dedupeIntegration(), nodeContextIntegration()],
    enableOpenTelemetrySetup: false,
    // `reportError` (src/lib/monitoring) is how errors get here, so crashes are reported by the handler itself.
  });
}
