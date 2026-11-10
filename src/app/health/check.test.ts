import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHealthCheck, HEALTH_CACHE_MS, HEALTH_REPORT_EVERY_MS, HEALTH_TIMEOUT_MS } from "./check";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup(query: () => Promise<unknown>) {
  const report = vi.fn();
  const q = vi.fn(query);
  const isHealthy = createHealthCheck({ query: q, report, now: () => Date.now() });
  return { isHealthy, query: q, report };
}

describe("createHealthCheck", () => {
  it("is healthy when the database answers", async () => {
    const { isHealthy, report } = setup(async () => [{ "?column?": 1 }]);
    expect(await isHealthy()).toBe(true);
    expect(report).not.toHaveBeenCalled();
  });

  it("is unhealthy, and reports, when the query fails", async () => {
    const { isHealthy, report } = setup(async () => {
      throw new Error("connection refused");
    });
    expect(await isHealthy()).toBe(false);
    expect(report).toHaveBeenCalledTimes(1);
  });

  it("is unhealthy after the timeout when the database never answers", async () => {
    const { isHealthy, report } = setup(() => new Promise(() => {}));
    const answer = isHealthy();
    await vi.advanceTimersByTimeAsync(HEALTH_TIMEOUT_MS);
    expect(await answer).toBe(false);
    expect(String(report.mock.calls[0][0])).toContain("did not answer");
  });

  it("answers from memory for 15 seconds, then asks the database again", async () => {
    const { isHealthy, query } = setup(async () => 1);
    await isHealthy();
    await isHealthy();
    vi.advanceTimersByTime(HEALTH_CACHE_MS - 1);
    await isHealthy();
    expect(query).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    await isHealthy();
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("caches a failure too, so an outage does not hammer the database", async () => {
    const { isHealthy, query } = setup(async () => {
      throw new Error("down");
    });
    await isHealthy();
    await isHealthy();
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("shares one check between simultaneous requests", async () => {
    let finish: () => void = () => {};
    const { isHealthy, query } = setup(() => new Promise<void>((resolve) => (finish = resolve)));
    const all = Promise.all([isHealthy(), isHealthy(), isHealthy()]);
    finish();
    expect(await all).toEqual([true, true, true]);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("recovers: healthy again once the database is back and the cache has expired", async () => {
    let up = false;
    const { isHealthy } = setup(async () => {
      if (!up) throw new Error("down");
    });
    expect(await isHealthy()).toBe(false);
    up = true;
    vi.advanceTimersByTime(HEALTH_CACHE_MS);
    expect(await isHealthy()).toBe(true);
  });

  it("reports a continuing failure at most once a minute", async () => {
    const { isHealthy, report } = setup(async () => {
      throw new Error("down");
    });
    // A check every 15 seconds for 2 minutes.
    for (let i = 0; i < 9; i++) {
      await isHealthy();
      vi.advanceTimersByTime(HEALTH_CACHE_MS);
    }
    // t = 0, 15, ..., 120 seconds: reports at 0, 60 and 120.
    expect(report).toHaveBeenCalledTimes(3);
    expect(HEALTH_REPORT_EVERY_MS).toBe(60_000);
  });

  it("still answers when the reporter throws", async () => {
    const report = vi.fn(() => {
      throw new Error("reporter broke");
    });
    const isHealthy = createHealthCheck({
      query: async () => {
        throw new Error("down");
      },
      report,
    });
    expect(await isHealthy()).toBe(false);
  });
});
