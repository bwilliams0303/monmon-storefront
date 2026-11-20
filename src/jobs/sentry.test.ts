import { beforeEach, describe, expect, it, vi } from "vitest";

const sdk = vi.hoisted(() => ({
  captureCheckIn: vi.fn(() => "check-in-1"),
  isInitialized: vi.fn(() => true),
}));

vi.mock("@sentry/node", () => ({
  captureCheckIn: sdk.captureCheckIn,
  isInitialized: sdk.isInitialized,
  init: vi.fn(),
  dedupeIntegration: vi.fn(),
  linkedErrorsIntegration: vi.fn(),
  nodeContextIntegration: vi.fn(),
}));

import { JOB_INTERVAL_MINUTES, JOB_SCHEDULE_CRONTAB } from "./schedule";
import { CRON_MONITOR_CONFIG, CRON_MONITOR_SLUG, finishCronCheckIn, startCronCheckIn } from "./sentry";

beforeEach(() => {
  vi.clearAllMocks();
  sdk.isInitialized.mockReturnValue(true);
  sdk.captureCheckIn.mockReturnValue("check-in-1");
});

describe("cron check-ins", () => {
  it("uses the one monitor slug and the agreed monitor settings", () => {
    expect(CRON_MONITOR_SLUG).toBe("expire-holds");
    expect(CRON_MONITOR_CONFIG).toEqual({
      schedule: { type: "crontab", value: "*/15 * * * *" },
      checkinMargin: 5,
      maxRuntime: 2,
      timezone: "UTC",
      failureIssueThreshold: 2,
      recoveryThreshold: 1,
    });
  });

  it("follows the job's schedule and keeps the margins inside one interval", () => {
    expect(CRON_MONITOR_CONFIG.schedule).toEqual({ type: "crontab", value: JOB_SCHEDULE_CRONTAB });
    expect(CRON_MONITOR_CONFIG.checkinMargin).toBeLessThan(JOB_INTERVAL_MINUTES);
    expect(CRON_MONITOR_CONFIG.maxRuntime).toBeLessThan(JOB_INTERVAL_MINUTES);
    // Two missed or failed runs in a row (30 silent minutes) raise an issue, matching the cron-not-running alarm.
    expect(CRON_MONITOR_CONFIG.failureIssueThreshold * JOB_INTERVAL_MINUTES).toBe(30);
  });

  it("sends in_progress with the monitor config, then ok with the same id and a duration", () => {
    const checkIn = startCronCheckIn();
    expect(sdk.captureCheckIn).toHaveBeenCalledWith(
      { monitorSlug: "expire-holds", status: "in_progress" },
      CRON_MONITOR_CONFIG,
    );
    expect(checkIn?.id).toBe("check-in-1");

    finishCronCheckIn(checkIn, true);
    expect(sdk.captureCheckIn).toHaveBeenLastCalledWith(
      { monitorSlug: "expire-holds", status: "ok", checkInId: "check-in-1", duration: expect.any(Number) },
      CRON_MONITOR_CONFIG,
    );
  });

  it("sends error when the run failed", () => {
    finishCronCheckIn(startCronCheckIn(), false);
    expect(sdk.captureCheckIn).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: "error", checkInId: "check-in-1" }),
      CRON_MONITOR_CONFIG,
    );
  });

  it("does nothing without a started Sentry (no DSN)", () => {
    sdk.isInitialized.mockReturnValue(false);
    const checkIn = startCronCheckIn();
    expect(checkIn).toBeUndefined();
    finishCronCheckIn(checkIn, true);
    expect(sdk.captureCheckIn).not.toHaveBeenCalled();
  });

  it("never throws when the SDK does", () => {
    sdk.captureCheckIn.mockImplementation(() => {
      throw new Error("sdk broke");
    });
    expect(startCronCheckIn()).toBeUndefined();
    expect(() => finishCronCheckIn({ id: "x", startedAtMs: Date.now() }, true)).not.toThrow();
  });
});
