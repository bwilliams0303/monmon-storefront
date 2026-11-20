// How often the scheduled job runs, in one place. Plain values only: this file is reachable from
// the Lambda (src/jobs/expire-holds.ts), so no "server-only" and no "@/" imports.
//
// The job runs every 15 minutes, at :00, :15, :30 and :45 UTC, so the Neon database can sleep
// between runs. infra/cron.ts cannot import this file, so it repeats JOB_SCHEDULE_EXPRESSION as a
// literal, and src/jobs/schedule.test.ts fails if the two disagree.
export const JOB_INTERVAL_MINUTES = 15;

/** The EventBridge Scheduler expression for infra/cron.ts: clock-aligned, not "15 minutes after the deploy". */
export const JOB_SCHEDULE_EXPRESSION = `cron(0/${JOB_INTERVAL_MINUTES} * * * ? *)`;

/** The same schedule as a crontab line, for the Sentry cron monitor (src/jobs/sentry.ts). */
export const JOB_SCHEDULE_CRONTAB = `*/${JOB_INTERVAL_MINUTES} * * * *`;

/**
 * True for the first run of each UTC hour: the one that starts in minutes 0 to 14. "Less than the
 * interval", not "equal to 0", so a run that starts a little late still counts, and exactly one run
 * an hour does.
 */
export function isFirstRunOfHour(now: Date): boolean {
  return now.getUTCMinutes() < JOB_INTERVAL_MINUTES;
}
