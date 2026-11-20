// The production alarm catalog for infra/alerts.ts: names, plain-language descriptions, thresholds
// and metric-math queries. Kept free of SST globals so it can be unit tested.
//
// Cost: CloudWatch gives 10 standard alarms free per month, then $0.10 each. Metric-math alarms
// count as ONE standard alarm however many metrics they read. Composite alarms, sub-minute
// alarms and anomaly-detection alarms all cost extra and are deliberately not used. The catalog
// below is pinned at exactly 10 entries by alarm-specs.test.ts.

const alarmPrefix = "monmonweb-production";

export type AlarmSpec = { id: string; name: string; description: string };

const percent = (fraction: number) => +(fraction * 100).toFixed(2);

function spec(id: string, label: string, description: string): AlarmSpec {
  return { id, name: `${alarmPrefix}-${label}`, description };
}

// --- Thresholds (named so a human can find and tune them) ----------------------------------

// Security events are normal in small numbers: a mistyped link, a shopper pressing Checkout a few
// times. 20 or more in 5 minutes is not.
export const securityEventThreshold = 20;

// web-slow. Duration is in milliseconds. Admin Shippo label purchases legitimately take up to
// 20 s (one label per request) and the function timeout is 45 s, so the threshold sits above the
// legitimate maximum and below the timeout: a p95 over 25 s means the slowest 5% of requests are
// close to timing out. p95 (not p99) so a handful of requests a minute still gives a meaningful
// number; 5-minute periods so a quiet site has several requests per datapoint; 3 of 3 datapoints
// (15 minutes) so one slow request, a cold start or a bulk label session cannot alert on its own.
// Windows with no requests have no datapoint and count as OK. We rely on the M-of-N rule, not
// `evaluateLowSampleCountPercentiles: "ignore"`: with "ignore", a window needs 20 requests before
// p95 counts, so a quiet store would never alert at all.
export const webSlowThresholdMs = 25_000;
export const webSlowPeriodSeconds = 300;
export const webSlowDatapoints = 3;

// cloudfront-5xx. A minute counts as bad when at least this share of its requests failed with a
// 5xx (the metric is a percentage). Three bad minutes out of five are needed, so a single failed
// request at low traffic (one minute only) cannot alert, while a real outage can.
export const cloudfrontErrorRatePercent = 5;
export const cloudfrontBadMinutes = 3;
export const cloudfrontWindowMinutes = 5;

// email-reputation. AWS puts an SES account under review at a 5% bounce rate or a 0.1% complaint
// rate and may pause sending at 10% / 0.5%. SES publishes these as fractions (0.04 = 4%).
// Alarm earlier.
export const sesBounceRateThreshold = 0.04;
export const sesComplaintRateThreshold = 0.0008;

// cron-not-running. The job runs every 15 minutes (src/jobs/schedule.ts, checked by
// alarm-specs.test.ts). One 15-minute period holds exactly one run. Two empty periods in a row
// (30 silent minutes) alarm, so one skipped run does not. 900 seconds is standard resolution, so
// this stays one standard alarm.
export const cronNotRunningPeriodSeconds = 900;
export const cronNotRunningDatapoints = 2;

// --- The 10 alarms --------------------------------------------------------------------------

export const alarmSpecs = {
  webErrorReports: spec(
    "WebErrorAlarm",
    "web-error-reports",
    "The web function logged an application error report in the last 5 minutes. Check its CloudWatch log group.",
  ),
  cronErrorReports: spec(
    "CronErrorAlarm",
    "cron-error-reports",
    "The cron function logged an application error report in the last 5 minutes. Check its CloudWatch log group.",
  ),
  webSecurityEvents: spec(
    "WebSecurityEventAlarm",
    "web-security-events",
    `${securityEventThreshold} or more security events (refused sign-ins, rate-limit hits, admin denials, failed password resets) in 5 minutes. Find them in CloudWatch Logs Insights on the web function's log group: filter @message like /"event":"/ and group by the event name.`,
  ),
  webFailed: spec(
    "WebFailedAlarm",
    "web-failed",
    "The web server function failed or was throttled in the last 5 minutes. It could be either: this alarm adds the two together. To tell which, open the web function in the Lambda console > Monitor tab and look at the Errors graph (it threw, timed out or ran out of memory; the log group shows why) and the Throttles graph (Lambda refused requests because the concurrency limit was reached).",
  ),
  cronCrashed: spec(
    "CronCrashAlarm",
    "cron-crashed",
    "The hold-expiry cron function failed in the last 5 minutes (it threw or timed out).",
  ),
  cronNotRunning: spec(
    "CronNotRunningAlarm",
    "cron-not-running",
    `The hold-expiry cron function has not run at all for the last ${cronNotRunningDatapoints * (cronNotRunningPeriodSeconds / 60)} minutes. It normally runs every ${cronNotRunningPeriodSeconds / 60} minutes, so expired checkout holds and discount codes are not being processed. Check that the ExpireHolds EventBridge schedule rule is enabled (EventBridge console > Rules) and look at the function's Invocations graph in the Lambda console.`,
  ),
  webSlow: spec(
    "WebSlowAlarm",
    "web-slow",
    `The web server function's p95 duration was over ${webSlowThresholdMs / 1000} seconds in each of the last ${webSlowDatapoints * (webSlowPeriodSeconds / 60)} minutes: the slowest 5% of page loads are close to the 45 second timeout. Open the web function in the Lambda console > Monitor tab > Duration graph (set the statistic to p95), then check the database (Neon) and the log group for slow requests.`,
  ),
  cloudfront5xx: spec(
    "CloudFront5xxAlarm",
    "cloudfront-5xx",
    `Visitors got server errors (HTTP 5xx) from the site: at least ${cloudfrontErrorRatePercent}% of requests failed in ${cloudfrontBadMinutes} of the last ${cloudfrontWindowMinutes} minutes. Open CloudFront > the site distribution > Monitoring (the metrics live in the us-east-1 region), then check the web function's log group for the cause.`,
  ),
  authTriggersFailed: spec(
    "AuthTriggersFailedAlarm",
    "auth-triggers-failed",
    "One of the sign-in helper functions (AuthPreSignUp or AuthPostConfirmation) failed in the last 5 minutes, so someone may be unable to sign up or sign in. Open each in the Lambda console > Monitor tab > Errors graph to see which one, then read its log group.",
  ),
  emailReputation: spec(
    "EmailReputationAlarm",
    "email-reputation",
    `Email sending reputation is getting close to AWS's limits. Look at two numbers in the SES console (us-west-2) > Reputation metrics: the bounce rate (alarm at ${percent(sesBounceRateThreshold)}%; AWS reviews the account at 5% and may pause sending at 10%) and the complaint rate (alarm at ${percent(sesComplaintRateThreshold)}%; review at 0.1%, pause at 0.5%). Order and sign-in emails stop if sending is paused.`,
  ),
} satisfies Record<string, AlarmSpec>;

export type AlarmKey = keyof typeof alarmSpecs;

// --- Metric-math query builders -----------------------------------------------------------
// The shapes match aws.cloudwatch.MetricAlarm's `metricQueries`. `N` is a plain string in tests
// and a Pulumi Output<string> in alerts.ts.

export type MetricQuery<N> = {
  id: string;
  label?: string;
  expression?: string;
  returnData?: boolean;
  period?: number;
  metric?: {
    namespace: string;
    metricName: string;
    period: number;
    stat: string;
    dimensions?: Record<string, N | string>;
  };
};

function metric<N>(
  id: string,
  namespace: string,
  metricName: string,
  period: number,
  stat: string,
  dimensions?: Record<string, N | string>,
): MetricQuery<N> {
  return { id, metric: { namespace, metricName, period, stat, dimensions }, returnData: false };
}

function expression<N>(id: string, label: string, expr: string, period: number): MetricQuery<N> {
  return { id, label, expression: expr, period, returnData: true };
}

// web-failed: errors + throttles of the web function. FILL(x, 0) because Lambda publishes
// nothing for a metric while it is zero, and math over a missing series is missing.
export function webFailedQueries<N>(functionName: N): MetricQuery<N>[] {
  const dimensions = { FunctionName: functionName };
  return [
    metric("errors", "AWS/Lambda", "Errors", 300, "Sum", dimensions),
    metric("throttles", "AWS/Lambda", "Throttles", 300, "Sum", dimensions),
    expression("failed", "Errors plus throttles", "FILL(errors, 0) + FILL(throttles, 0)", 300),
  ];
}

// auth-triggers-failed: errors of both Cognito trigger functions, summed.
export function authTriggerQueries<N>(preSignUpName: N, postConfirmationName: N): MetricQuery<N>[] {
  return [
    metric("preSignUp", "AWS/Lambda", "Errors", 300, "Sum", { FunctionName: preSignUpName }),
    metric("postConfirmation", "AWS/Lambda", "Errors", 300, "Sum", { FunctionName: postConfirmationName }),
    expression("failed", "Trigger errors", "FILL(preSignUp, 0) + FILL(postConfirmation, 0)", 300),
  ];
}

// cloudfront-5xx: failed requests per minute, counted only in minutes where the 5xx rate is at or
// above the threshold. CloudFront metrics always use the Region dimension "Global".
export function cloudfront5xxQueries<N>(distributionId: N): MetricQuery<N>[] {
  const dimensions = { DistributionId: distributionId, Region: "Global" };
  return [
    metric("rate", "AWS/CloudFront", "5xxErrorRate", 60, "Average", dimensions),
    metric("requests", "AWS/CloudFront", "Requests", 60, "Sum", dimensions),
    expression(
      "failed",
      "Failed requests (minutes over the error rate)",
      `IF(FILL(rate, 0) >= ${cloudfrontErrorRatePercent}, FILL(rate, 0) * FILL(requests, 0) / 100, 0)`,
      60,
    ),
  ];
}

// email-reputation: 1 when either SES account rate is over its early-warning threshold.
export function emailReputationQueries<N>(): MetricQuery<N>[] {
  return [
    metric("bounce", "AWS/SES", "Reputation.BounceRate", 3600, "Maximum"),
    metric("complaint", "AWS/SES", "Reputation.ComplaintRate", 3600, "Maximum"),
    expression(
      "over",
      "1 when bounce or complaint rate is over its limit",
      `IF(FILL(bounce, 0) >= ${sesBounceRateThreshold} OR FILL(complaint, 0) >= ${sesComplaintRateThreshold}, 1, 0)`,
      3600,
    ),
  ];
}
