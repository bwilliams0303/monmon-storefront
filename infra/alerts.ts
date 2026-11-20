// Production alarms by email. Production only: other stages create nothing here.
//
// EXACTLY 10 alarms, the CloudWatch free allowance (10 standard alarms free, then $0.10 each per
// month), so this costs $0. Metric-math alarms count as one. Composite, sub-minute and
// anomaly-detection alarms cost extra and are not used. Adding an 11th alarm costs $0.10 a month:
// alarm-specs.test.ts fails until the count is deliberately changed. The alarms (names start
// `monmonweb-production-`; definitions and plain-language descriptions in infra/alarm-specs.ts):
//   1. web-error-reports   application error reports logged by the web function (log metric filter,
//                          src/lib/monitoring/report.ts writes one JSON line per server error)
//   2. cron-error-reports  the same for the scheduled cron function (every 15 minutes)
//   3. web-security-events a spike of security events on the web function (refused sign-ins,
//                          rate-limit hits, admin denials; src/lib/monitoring/security-log.ts)
//   4. web-failed          web function Errors + Throttles (one alarm for both: crashes, timeouts,
//                          out-of-memory and refused requests write no error report above)
//   5. cron-crashed        the cron function threw or timed out (its handler throws when a step failed)
//   6. cron-not-running    the cron function stopped running (Invocations below 1 for two 15-minute periods)
//   7. web-slow            web function p95 Duration over 25 s for 15 minutes
//   8. cloudfront-5xx      visitors getting 5xx errors from CloudFront (metrics live in us-east-1)
//   9. auth-triggers-failed either Cognito trigger function (AuthPreSignUp, AuthPostConfirmation) failed
//  10. email-reputation    SES account bounce or complaint rate approaching AWS's review limits
// Each alarm emails the address below through an SNS topic (a second topic in us-east-1 serves
// alarm 8: an alarm can only notify a topic in its own region). Alarms send on ALARM only, not on
// recovery, to keep the inbox quiet.
import { securityEventPattern } from "./alert-patterns";
import {
  type AlarmKey,
  alarmSpecs,
  authTriggerQueries,
  cloudfront5xxQueries,
  cloudfrontBadMinutes,
  cloudfrontWindowMinutes,
  cronNotRunningDatapoints,
  cronNotRunningPeriodSeconds,
  emailReputationQueries,
  securityEventThreshold,
  webFailedQueries,
  webSlowDatapoints,
  webSlowPeriodSeconds,
  webSlowThresholdMs,
} from "./alarm-specs";
import { postConfirmation, preSignUp } from "./auth";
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

// The cron logs its own failures as JSON reports (matched above). `?ERROR` also catches the line
// the Lambda runtime itself writes, tagged with a bare `ERROR` level, when the handler throws or
// times out. (Filter terms are case sensitive; the cron's JSON result lines use lowercase `error`.)
const cronErrorPattern = `?${appErrorPattern} ?ERROR`;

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

  // CloudFront publishes its metrics only in us-east-1, and an alarm can only notify an SNS topic
  // in its own region, so cloudfront-5xx needs its own provider, topic and email subscription.
  // SNS emails a second confirmation link for it after the first deploy.
  const usEast1 = new aws.Provider("UsEast1", { region: "us-east-1" });
  const topicUsEast1 = new aws.sns.Topic(
    "AlertsTopicUsEast1",
    { name: "monmonweb-production-alerts-us-east-1" },
    { provider: usEast1 },
  );
  new aws.sns.TopicSubscription(
    "AlertsEmailUsEast1",
    { topic: topicUsEast1.arn, protocol: "email", endpoint: alertEmail },
    { provider: usEast1 },
  );

  // The only place a MetricAlarm is created, so every alarm uses the catalog's name and
  // description (alarm-specs.test.ts counts the calls). All alarms notify on ALARM only.
  function createAlarm(
    key: AlarmKey,
    args: Omit<aws.cloudwatch.MetricAlarmArgs, "name" | "alarmDescription" | "alarmActions">,
    notify: { arn: $util.Output<string>; provider?: aws.Provider } = { arn: topic.arn },
  ) {
    const alarm = alarmSpecs[key];
    return new aws.cloudwatch.MetricAlarm(
      alarm.id,
      {
        name: alarm.name,
        alarmDescription: alarm.description,
        alarmActions: [notify.arn],
        ...args,
      },
      notify.provider ? { provider: notify.provider } : undefined,
    );
  }

  // The log group each function actually writes to. Both are SST Function components:
  // `site.nodes.server` is the Next.js server function, `expireHolds.nodes.function` the cron's.
  const server = site.nodes.server;
  if (!server) throw new Error("The Web site has no server function to watch");
  const webLogGroupName = server.nodes.logGroup.apply((group) => group!.name);
  const cronLogGroupName = expireHolds.nodes.function
    .apply((fn) => fn.nodes.logGroup)
    .apply((group) => group!.name);
  const cronFunctionName = expireHolds.nodes.function.name;

  function errorReportAlarm(
    key: AlarmKey,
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
    createAlarm(key, {
      namespace,
      metricName: filter.metricTransformation.name,
      statistic: "Sum",
      period: 300,
      evaluationPeriods: 1,
      threshold: 1,
      comparisonOperator: "GreaterThanOrEqualToThreshold",
      treatMissingData: "notBreaching",
    });
  }

  errorReportAlarm("webErrorReports", "Web", "web", webLogGroupName, appErrorPattern);
  errorReportAlarm("cronErrorReports", "Cron", "cron", cronLogGroupName, cronErrorPattern);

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
  createAlarm("webSecurityEvents", {
    namespace,
    metricName: securityFilter.metricTransformation.name,
    statistic: "Sum",
    period: 300,
    evaluationPeriods: 1,
    threshold: securityEventThreshold,
    comparisonOperator: "GreaterThanOrEqualToThreshold",
    treatMissingData: "notBreaching",
  });

  // The web function failing: crashes, timeouts and out-of-memory kills never reach the app's
  // error reporting, and throttled requests never start the function. One alarm for both.
  createAlarm("webFailed", {
    metricQueries: webFailedQueries(server.name),
    evaluationPeriods: 1,
    threshold: 1,
    comparisonOperator: "GreaterThanOrEqualToThreshold",
    treatMissingData: "notBreaching",
  });

  createAlarm("cronCrashed", {
    namespace: "AWS/Lambda",
    metricName: "Errors",
    dimensions: { FunctionName: cronFunctionName },
    statistic: "Sum",
    period: 300,
    evaluationPeriods: 1,
    threshold: 1,
    comparisonOperator: "GreaterThanOrEqualToThreshold",
    treatMissingData: "notBreaching",
  });

  // The cron normally runs every 15 minutes. Two 15-minute periods (one run each) that must BOTH
  // have fewer than 1 invocation: one skipped run does not alert, 30 silent minutes do. Lambda
  // publishes nothing when there are no invocations, so missing data counts as breaching here.
  createAlarm("cronNotRunning", {
    namespace: "AWS/Lambda",
    metricName: "Invocations",
    dimensions: { FunctionName: cronFunctionName },
    statistic: "Sum",
    period: cronNotRunningPeriodSeconds,
    evaluationPeriods: cronNotRunningDatapoints,
    datapointsToAlarm: cronNotRunningDatapoints,
    threshold: 1,
    comparisonOperator: "LessThanThreshold",
    treatMissingData: "breaching",
  });

  // See the comment on webSlowThresholdMs for why p95, 5-minute periods and 3 of 3.
  createAlarm("webSlow", {
    namespace: "AWS/Lambda",
    metricName: "Duration",
    dimensions: { FunctionName: server.name },
    extendedStatistic: "p95",
    period: webSlowPeriodSeconds,
    evaluationPeriods: webSlowDatapoints,
    datapointsToAlarm: webSlowDatapoints,
    threshold: webSlowThresholdMs,
    comparisonOperator: "GreaterThanThreshold",
    treatMissingData: "notBreaching",
  });

  // CloudFront metrics are in us-east-1, so this alarm, its provider and its topic are too.
  const distribution = site.nodes.cdn?.nodes.distribution;
  if (!distribution) throw new Error("The Web site has no CloudFront distribution to watch");
  createAlarm(
    "cloudfront5xx",
    {
      metricQueries: cloudfront5xxQueries(distribution.id),
      evaluationPeriods: cloudfrontWindowMinutes,
      datapointsToAlarm: cloudfrontBadMinutes,
      threshold: 1,
      comparisonOperator: "GreaterThanOrEqualToThreshold",
      treatMissingData: "notBreaching",
    },
    { arn: topicUsEast1.arn, provider: usEast1 },
  );

  createAlarm("authTriggersFailed", {
    metricQueries: authTriggerQueries(
      preSignUp.nodes.function.name,
      postConfirmation.nodes.function.name,
    ),
    evaluationPeriods: 1,
    threshold: 1,
    comparisonOperator: "GreaterThanOrEqualToThreshold",
    treatMissingData: "notBreaching",
  });

  // SES account reputation, in the site's own region. Hourly periods: SES publishes these
  // sparsely, so a short period would mostly be empty.
  createAlarm("emailReputation", {
    metricQueries: emailReputationQueries(),
    evaluationPeriods: 1,
    threshold: 1,
    comparisonOperator: "GreaterThanOrEqualToThreshold",
    treatMissingData: "notBreaching",
  });
}
