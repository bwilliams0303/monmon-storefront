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
      schedule: { type: "interval", value: 1, unit: "minute" },
      checkinMargin: 5,
      maxRuntime: 2,
      timezone: "UTC",
      failureIssueThreshold: 5,
      recoveryThreshold: 1,
    });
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
