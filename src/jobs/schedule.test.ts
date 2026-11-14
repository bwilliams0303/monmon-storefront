import { describe, expect, it } from "vitest";
import { isFirstRunOfHour, JOB_INTERVAL_MINUTES, JOB_SCHEDULE_CRONTAB, JOB_SCHEDULE_EXPRESSION } from "./schedule";

describe("the job schedule", () => {
  it("is every 15 minutes, and the runs line up with the clock hour", () => {
    expect(JOB_INTERVAL_MINUTES).toBe(15);
    expect(60 % JOB_INTERVAL_MINUTES).toBe(0);
    expect(JOB_SCHEDULE_EXPRESSION).toBe("cron(0/15 * * * ? *)");
    expect(JOB_SCHEDULE_CRONTAB).toBe("*/15 * * * *");
  });

});

describe("isFirstRunOfHour", () => {
  it("is true for a run starting in minutes 0 to 14, even a late one", () => {
    for (const minute of [0, 1, 14]) {
      expect(isFirstRunOfHour(new Date(Date.UTC(2026, 10, 13, 10, minute, 59)))).toBe(true);
    }
  });

  it("is false from minute 15 on", () => {
    for (const minute of [15, 16, 30, 45, 59]) {
      expect(isFirstRunOfHour(new Date(Date.UTC(2026, 10, 13, 10, minute, 0)))).toBe(false);
    }
  });

  it("is true for exactly one scheduled run an hour", () => {
    const runs = Array.from({ length: 60 / JOB_INTERVAL_MINUTES }, (_, i) =>
      new Date(Date.UTC(2026, 10, 13, 10, i * JOB_INTERVAL_MINUTES, 5)),
    );
    expect(runs.filter(isFirstRunOfHour)).toHaveLength(1);
  });
});
