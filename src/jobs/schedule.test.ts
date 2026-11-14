import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isFirstRunOfHour, JOB_INTERVAL_MINUTES, JOB_SCHEDULE_CRONTAB, JOB_SCHEDULE_EXPRESSION } from "./schedule";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("the job schedule", () => {
  it("is every 15 minutes, and the runs line up with the clock hour", () => {
    expect(JOB_INTERVAL_MINUTES).toBe(15);
    expect(60 % JOB_INTERVAL_MINUTES).toBe(0);
    expect(JOB_SCHEDULE_EXPRESSION).toBe("cron(0/15 * * * ? *)");
    expect(JOB_SCHEDULE_CRONTAB).toBe("*/15 * * * *");
  });

  it("is the schedule infra/cron.ts deploys (clock-aligned cron, not a rate)", () => {
    const code = read("../../infra/cron.ts").replace(/^\s*\/\/.*$/gm, "");
    expect(code).toContain(`schedule: "${JOB_SCHEDULE_EXPRESSION}"`);
    expect(code).not.toMatch(/rate\(/);
  });

  it("keeps the Lambda's timeout well inside one interval", () => {
    const timeout = read("../../infra/cron.ts").match(/timeout: "(\d+) seconds"/);
    expect(timeout).not.toBeNull();
    expect(Number(timeout![1])).toBeLessThan(JOB_INTERVAL_MINUTES * 60);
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

describe("what the admin is told about the retry timing", () => {
  it("says 15 minutes, not a minute, on the subscribers page and in the removal message", () => {
    const page = read("../app/admin/subscribers/page.tsx");
    const actions = read("../lib/admin/subscribers/actions.ts");
    expect(page).toContain("the site keeps trying every 15 minutes");
    expect(page).not.toMatch(/every minute/);
    expect(actions).toContain("will be sent automatically, usually within about 15 minutes.");
    expect(actions).not.toMatch(/within a few minutes/);
  });
});
