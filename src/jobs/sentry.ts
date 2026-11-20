// Sentry for the cron Lambda, which runs outside Next.js (see expire-holds.ts: no "server-only",
// no "@/" imports). Errors only: no OpenTelemetry, no auto-instrumentation, no traces.
import {
  captureCheckIn,
  dedupeIntegration,
  init,
  isInitialized,
  linkedErrorsIntegration,
  nodeContextIntegration,
} from "@sentry/node";
import { JOB_SCHEDULE_CRONTAB } from "./schedule.ts";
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

/** The one cron monitor in Sentry (the free plan includes exactly one). Do not add a second slug. */
export const CRON_MONITOR_SLUG = "expire-holds";

/** Sentry creates or updates the monitor from this on every check-in, so nobody sets it up by hand. */
export const CRON_MONITOR_CONFIG = {
  /** The same clock-aligned schedule AWS runs (infra/cron.ts): :00, :15, :30 and :45 UTC. */
  schedule: { type: "crontab", value: JOB_SCHEDULE_CRONTAB },
  /** Minutes late before a check-in counts as missed. Unchanged: EventBridge starts runs within seconds, and 5 is well under the 15-minute interval. */
  checkinMargin: 5,
  /** Minutes a run may stay in progress before it counts as failed. Unchanged: the Lambda's own timeout (50 seconds) is shorter. */
  maxRuntime: 2,
  timezone: "UTC",
  /**
   * Consecutive failed or missed check-ins before Sentry raises an issue (and emails). Was 5 when
   * runs were a minute apart (5 minutes); 2 now is 30 minutes, the same silence the cron-not-running
   * alarm waits for. Five would mean 75 minutes.
   */
  failureIssueThreshold: 2,
  /** Consecutive good check-ins that close it. */
  recoveryThreshold: 1,
} as const;

export type CronCheckIn = { id: string; startedAtMs: number };

/**
 * Tells Sentry a run has started. Undefined (and nothing sent) without a started Sentry, i.e. no DSN.
 * Never throws. The send is queued; the handler's `finally` flushes it.
 */
export function startCronCheckIn(): CronCheckIn | undefined {
  try {
    if (!isInitialized()) return undefined;
    const id = captureCheckIn({ monitorSlug: CRON_MONITOR_SLUG, status: "in_progress" }, CRON_MONITOR_CONFIG);
    return { id, startedAtMs: Date.now() };
  } catch {
    return undefined;
  }
}

/** Tells Sentry how the run ended ("ok" or "error") and how long it took. Never throws. */
export function finishCronCheckIn(checkIn: CronCheckIn | undefined, ok: boolean): void {
  try {
    if (!checkIn) return;
    captureCheckIn(
      {
        monitorSlug: CRON_MONITOR_SLUG,
        status: ok ? "ok" : "error",
        checkInId: checkIn.id,
        duration: (Date.now() - checkIn.startedAtMs) / 1000,
      },
      CRON_MONITOR_CONFIG,
    );
  } catch {
    // Monitoring must never break the job.
  }
}
