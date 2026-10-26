// Production error alerts by email. Production only: other stages create nothing here.
//
// Three kinds of failure are watched, on the web server function and the per-minute hold-expiry
// cron function:
//   1. Application error reports: src/lib/monitoring/report.ts writes one JSON line per server
//      error to stderr (`{"level":"error",...}`). A metric filter counts them.
//   2. The cron function crashing (the AWS/Lambda `Errors` metric). The cron handler throws when
//      a step failed, so this also fires for a failed expiry or discount-code step.
//   3. The web function crashing or being throttled (the AWS/Lambda `Errors` and `Throttles`
//      metrics): an unhandled exception, a timeout or running out of memory writes no error report
//      above, and a throttled request never starts the function at all.
// A fourth, separate signal is watched on the web function: a spike of security events (refused
// sign-ins, rate-limit hits, admin denials), one JSON line each from src/lib/monitoring/security-log.ts.
// Each alarm emails the address below through one SNS topic. Alarms send on ALARM only (not on
// recovery) to keep the inbox quiet.
import { securityEventPattern } from "./alert-patterns";
import { expireHolds } from "./cron";
import { site } from "./web";

// The owner's ADMIN inbox, not customer support. SNS emails this address a confirmation link
// once after the first deploy; no alerts arrive until someone clicks it.
export const alertEmail = "owner@example.com";

const isProduction = $app.stage === "production";

// What an error report looks like in CloudWatch. Lambda's default text log format prefixes each
// stderr line with a timestamp, request id and level (`<time>\t<id>\tERROR\t{...json...}`), so
// the line as a whole is not JSON and a JSON filter pattern (`{ $.level = "error" }`) would not
// match. A quoted text term matches the exact phrase anywhere in the line, whatever the prefix.
// (Quotes inside a filter term are escaped with a backslash.) Any other format that still
// contains the report as a substring matches too.
const appErrorPattern = `"\\"level\\":\\"error\\""`;

// The cron's own failure messages are plain `console.error` text (src/jobs/expire-holds.ts), not
// JSON reports, so Lambda's text format tags them with a bare `ERROR` level. Match those too.
// (Filter terms are case sensitive; the cron's JSON result lines use lowercase `error`.)
const cronErrorPattern = `?${appErrorPattern} ?ERROR`;

// Security events (see securityEventPattern) are normal in small numbers: a mistyped link, a
// shopper pressing Checkout a few times. 20 or more in 5 minutes is not.
const securityEventThreshold = 20;

const namespace = "MonMonWeb/Production";

if (isProduction) {
  const topic = new aws.sns.Topic("AlertsTopic", {
    name: "monmonweb-production-alerts",
  });

  new aws.sns.TopicSubscription("AlertsEmail", {
    topic: topic.arn,
    protocol: "email",
    endpoint: alertEmail,
  });

  // The log group each function actually writes to. Both are SST Function components:
  // `site.nodes.server` is the Next.js server function, `expireHolds.nodes.function` the cron's.
  const server = site.nodes.server;
  if (!server) throw new Error("The Web site has no server function to watch");
  const webLogGroupName = server.nodes.logGroup.apply((group) => group!.name);
  const cronLogGroupName = expireHolds.nodes.function
    .apply((fn) => fn.nodes.logGroup)
    .apply((group) => group!.name);

  function errorReportAlarm(
    id: string,
    label: string,
    logGroupName: $util.Output<string>,
    pattern: string,
  ) {
    const metricName = `${id}AppErrors`;
    const filter = new aws.cloudwatch.LogMetricFilter(`${id}ErrorFilter`, {
      name: `monmonweb-production-${label}-error-reports`,
      logGroupName,
      pattern,
      metricTransformation: {
        name: metricName,
        namespace,
        value: "1",
        // Count 0 when nothing matches so the alarm has data (and treatMissingData stays moot).
        defaultValue: "0",
      },
    });
    new aws.cloudwatch.MetricAlarm(`${id}ErrorAlarm`, {
      name: `monmonweb-production-${label}-error-reports`,
      alarmDescription: `The ${label} function logged an application error report in the last 5 minutes. Check its CloudWatch log group.`,
      namespace,
      metricName: filter.metricTransformation.name,
      statistic: "Sum",
      period: 300,
      evaluationPeriods: 1,
      threshold: 1,
      comparisonOperator: "GreaterThanOrEqualToThreshold",
      treatMissingData: "notBreaching",
      alarmActions: [topic.arn],
    });
  }

  errorReportAlarm("Web", "web", webLogGroupName, appErrorPattern);
  errorReportAlarm("Cron", "cron", cronLogGroupName, cronErrorPattern);

  // One alarm for all security events, to keep the inbox quiet. To see which events fired, run this
  // in CloudWatch Logs Insights on the web function's log group for the alarm's time range:
  //   fields @timestamp, @message
  //   | filter @message like /"event":"/
  //   | parse @message /"event":"(?<event>[a-z_]+)"/
  //   | stats count(*) by event
  const securityFilter = new aws.cloudwatch.LogMetricFilter("WebSecurityEventFilter", {
    name: "monmonweb-production-web-security-events",
    logGroupName: webLogGroupName,
    pattern: securityEventPattern,
    metricTransformation: {
      name: "WebSecurityEvents",
      namespace,
      value: "1",
      defaultValue: "0",
    },
  });
  new aws.cloudwatch.MetricAlarm("WebSecurityEventAlarm", {
    name: "monmonweb-production-web-security-events",
    alarmDescription: `${securityEventThreshold} or more security events (refused sign-ins, rate-limit hits, admin denials, failed password resets) in 5 minutes. Find them in CloudWatch Logs Insights on the web function's log group: filter @message like /"event":"/ and group by the event name.`,
    namespace,
    metricName: securityFilter.metricTransformation.name,
    statistic: "Sum",
    period: 300,
    evaluationPeriods: 1,
    threshold: securityEventThreshold,
    comparisonOperator: "GreaterThanOrEqualToThreshold",
    treatMissingData: "notBreaching",
    alarmActions: [topic.arn],
  });

  // The web function itself failing: crashes, timeouts and out-of-memory kills never reach the
  // app's error reporting, and throttled requests never start the function.
  for (const [id, metricName, what] of [
    ["WebCrashAlarm", "Errors", "failed (it threw, timed out or ran out of memory)"],
    ["WebThrottleAlarm", "Throttles", "was throttled (Lambda refused requests: concurrency limit reached)"],
  ] as const) {
    new aws.cloudwatch.MetricAlarm(id, {
      name: `monmonweb-production-web-${metricName.toLowerCase()}`,
      alarmDescription: `The web server function ${what} in the last 5 minutes. Check its CloudWatch log group.`,
      namespace: "AWS/Lambda",
      metricName,
      dimensions: { FunctionName: server.name },
      statistic: "Sum",
      period: 300,
      evaluationPeriods: 1,
      threshold: 1,
      comparisonOperator: "GreaterThanOrEqualToThreshold",
      treatMissingData: "notBreaching",
      alarmActions: [topic.arn],
    });
  }

  new aws.cloudwatch.MetricAlarm("CronCrashAlarm", {
    name: "monmonweb-production-cron-crashed",
    alarmDescription:
      "The hold-expiry cron function failed in the last 5 minutes (it threw or timed out).",
    namespace: "AWS/Lambda",
    metricName: "Errors",
    dimensions: { FunctionName: expireHolds.nodes.function.name },
    statistic: "Sum",
    period: 300,
    evaluationPeriods: 1,
    threshold: 1,
    comparisonOperator: "GreaterThanOrEqualToThreshold",
    treatMissingData: "notBreaching",
    alarmActions: [topic.arn],
  });
}
