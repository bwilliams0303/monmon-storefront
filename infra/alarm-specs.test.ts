import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { JOB_INTERVAL_MINUTES } from "../src/jobs/schedule";
import {
  alarmSpecs,
  authTriggerQueries,
  cloudfront5xxQueries,
  cronNotRunningDatapoints,
  cronNotRunningPeriodSeconds,
  emailReputationQueries,
  sesBounceRateThreshold,
  sesComplaintRateThreshold,
  webFailedQueries,
  webSlowThresholdMs,
} from "./alarm-specs";

const specs = Object.values(alarmSpecs);
const alertsSource = readFileSync(new URL("./alerts.ts", import.meta.url), "utf8");

describe("alarm catalog", () => {
  it("is pinned at exactly 10 alarms (the CloudWatch free allowance; an 11th costs $0.10 a month)", () => {
    expect(specs).toHaveLength(10);
  });

  it("has unique names and ids, production-prefixed, with descriptions CloudWatch accepts", () => {
    expect(new Set(specs.map((s) => s.name)).size).toBe(10);
    expect(new Set(specs.map((s) => s.id)).size).toBe(10);
    for (const s of specs) {
      expect(s.name.startsWith("monmonweb-production-")).toBe(true);
      expect(s.description.length).toBeGreaterThan(40);
      expect(s.description.length).toBeLessThanOrEqual(1024);
    }
  });

  it("keeps the alarm names that already exist", () => {
    for (const label of ["web-error-reports", "cron-error-reports", "web-security-events", "cron-crashed"]) {
      expect(specs.map((s) => s.name)).toContain(`monmonweb-production-${label}`);
    }
  });

  it("is the only thing alerts.ts creates alarms from: one MetricAlarm call site, each key used once", () => {
    expect(alertsSource.match(/new aws\.cloudwatch\.MetricAlarm\(/g)).toHaveLength(1);
    for (const key of Object.keys(alarmSpecs)) {
      expect(alertsSource.match(new RegExp(`"${key}"`, "g")), key).toHaveLength(1);
    }
  });

  it("keeps the slow threshold above the longest legitimate request (20 s) and below the timeout (45 s)", () => {
    expect(webSlowThresholdMs).toBeGreaterThan(20_000);
    expect(webSlowThresholdMs).toBeLessThan(45_000);
  });

  describe("cron-not-running (the job runs every 15 minutes)", () => {
    const block = alertsSource.slice(alertsSource.indexOf('createAlarm("cronNotRunning"'));
    const alarm = block.slice(0, block.indexOf("});"));

    it("uses one period per job interval and needs two empty periods in a row", () => {
      expect(cronNotRunningPeriodSeconds).toBe(JOB_INTERVAL_MINUTES * 60);
      expect(cronNotRunningDatapoints).toBe(2);
      // One skipped run leaves one empty period: no alert. 30 silent minutes leave two: alert.
      expect(cronNotRunningDatapoints * JOB_INTERVAL_MINUTES).toBe(30);
    });

    it("stays one standard-resolution alarm (periods of 60 seconds or more, one MetricAlarm call site)", () => {
      expect(cronNotRunningPeriodSeconds).toBeGreaterThanOrEqual(60);
      expect(cronNotRunningPeriodSeconds % 60).toBe(0);
      expect(alertsSource.match(/new aws\.cloudwatch\.MetricAlarm\(/g)).toHaveLength(1);
      expect(alertsSource.match(/"cronNotRunning"/g)).toHaveLength(1);
    });

    it("is built from those values and counts missing data as breaching (no runs publish no data)", () => {
      expect(alarm).toContain("period: cronNotRunningPeriodSeconds");
      expect(alarm).toContain("evaluationPeriods: cronNotRunningDatapoints");
      expect(alarm).toContain("datapointsToAlarm: cronNotRunningDatapoints");
      expect(alarm).toContain('metricName: "Invocations"');
      expect(alarm).toContain('comparisonOperator: "LessThanThreshold"');
      expect(alarm).toContain('treatMissingData: "breaching"');
      expect(alarm).not.toMatch(/period: 60\b/);
    });

    it("tells the owner the real schedule and silence time", () => {
      const text = alarmSpecs.cronNotRunning.description;
      expect(text).toContain(`every ${JOB_INTERVAL_MINUTES} minutes`);
      expect(text).toContain(`${cronNotRunningDatapoints * JOB_INTERVAL_MINUTES} minutes`);
      expect(text).not.toMatch(/every minute|last 5 minutes/);
    });
  });

  it("tells the owner which metric to open for the merged web alarm", () => {
    expect(alarmSpecs.webFailed.description).toMatch(/Errors/);
    expect(alarmSpecs.webFailed.description).toMatch(/Throttles/);
    expect(alarmSpecs.emailReputation.description).toMatch(/bounce rate/);
    expect(alarmSpecs.emailReputation.description).toMatch(/complaint rate/);
  });
});

describe("metric queries", () => {
  const referenced = (queries: { id: string; expression?: string }[]) => {
    const expr = queries.find((q) => q.expression)!;
    const ids = queries.filter((q) => !q.expression).map((q) => q.id);
    return ids.every((id) => expr.expression!.includes(`FILL(${id}, 0)`));
  };

  it("returns data from exactly one query each, the expression", () => {
    for (const queries of [
      webFailedQueries("web"),
      authTriggerQueries("a", "b"),
      cloudfront5xxQueries("DIST"),
      emailReputationQueries<string>(),
    ]) {
      expect(queries.filter((q) => q.returnData)).toHaveLength(1);
      expect(queries.find((q) => q.returnData)?.expression).toBeDefined();
      expect(referenced(queries)).toBe(true);
    }
  });

  it("web-failed sums Errors and Throttles of the web function", () => {
    const queries = webFailedQueries("web-fn");
    expect(queries.map((q) => q.metric?.metricName)).toEqual(["Errors", "Throttles", undefined]);
    expect(queries[0].metric?.dimensions).toEqual({ FunctionName: "web-fn" });
  });

  it("auth-triggers-failed reads Errors of both trigger functions", () => {
    const [pre, post] = authTriggerQueries("pre-fn", "post-fn");
    expect(pre.metric?.dimensions).toEqual({ FunctionName: "pre-fn" });
    expect(post.metric?.dimensions).toEqual({ FunctionName: "post-fn" });
    expect(pre.metric?.metricName).toBe("Errors");
    expect(post.metric?.metricName).toBe("Errors");
  });

  it("cloudfront-5xx uses the Global region dimension and 1-minute periods", () => {
    const queries = cloudfront5xxQueries("E123");
    for (const q of queries) expect(q.metric?.dimensions ?? { DistributionId: "E123", Region: "Global" }).toEqual({ DistributionId: "E123", Region: "Global" });
    expect(queries.map((q) => q.metric?.metricName)).toEqual(["5xxErrorRate", "Requests", undefined]);
    expect(queries.every((q) => (q.metric?.period ?? q.period) === 60)).toBe(true);
  });

  it("email-reputation alarms before AWS's 5% / 0.1% review limits", () => {
    expect(sesBounceRateThreshold).toBeLessThan(0.05);
    expect(sesComplaintRateThreshold).toBeLessThan(0.001);
    const [bounce, complaint, over] = emailReputationQueries<string>();
    expect(bounce.metric?.metricName).toBe("Reputation.BounceRate");
    expect(complaint.metric?.metricName).toBe("Reputation.ComplaintRate");
    expect(over.expression).toContain(String(sesBounceRateThreshold));
    expect(over.expression).toContain(String(sesComplaintRateThreshold));
  });
});
