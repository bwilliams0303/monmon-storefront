import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db";
import {
  CRON_STRIPE_OPTIONS,
  DEFAULT_BUDGET_MS,
  SAFETY_MARGIN_MS,
  STEP_DEADLINE_SHARE,
  expireLapsedHolds,
  runMinuteJob,
  stepsFailed,
  type MinuteJobResult,
} from "./expire-holds";

const MINUTE_0 = new Date("2026-11-08T11:00:00Z");
const MINUTE_30 = new Date("2026-11-08T10:30:00Z");

/** A database holding `sessions` lapsed sessions; every other query finds nothing. */
function fakeDb(sessions: string[]) {
  const chain: Record<string, unknown> = {};
  for (const name of ["from", "leftJoin", "where", "orderBy"]) chain[name] = () => chain;
  chain.limit = async () => [];
  const lapsed: Record<string, unknown> = {};
  for (const name of ["from", "where"]) lapsed[name] = () => lapsed;
  lapsed.limit = async () => sessions.map((sessionId) => ({ sessionId }));
  const update = { set: () => ({ where: async () => undefined }) };
  return {
    selectDistinct: () => lapsed,
    select: () => chain,
    update: () => update,
    delete: () => ({ where: () => ({ returning: async () => [] }) }),
  } as unknown as Db;
}

/** Stripe where every lookup takes `seconds` of (fake) time and finds the session already expired. */
function slowStripe(seconds: number) {
  const retrieve = vi.fn(async () => {
    vi.advanceTimersByTime(seconds * 1000);
    return { status: "expired" };
  });
  return {
    checkout: { sessions: { retrieve, expire: vi.fn() } },
    coupons: { create: vi.fn(), del: vi.fn() },
    promotionCodes: { create: vi.fn(), update: vi.fn(), list: vi.fn() },
  } as never;
}

describe("the scheduled job's time budget", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(MINUTE_30);
  });
  afterEach(() => vi.useRealTimers());

  const sessions = ["cs_1", "cs_2", "cs_3", "cs_4", "cs_5"];

  it("stops starting new expiries at the deadline and counts the rest as deferred", async () => {
    const result = await expireLapsedHolds({
      db: fakeDb(sessions),
      stripe: slowStripe(10),
      deadline: Date.now() + 25_000,
    });
    // 10 s each: started at 0, 10 and 20 s (all before the 25 s deadline), not at 30 s.
    expect(result.released).toEqual(["cs_1", "cs_2", "cs_3"]);
    expect(result.deferred).toBe(2);
  });

  it("handles every session when there is no deadline", async () => {
    const result = await expireLapsedHolds({ db: fakeDb(sessions), stripe: slowStripe(10) });
    expect(result.released).toHaveLength(5);
    expect(result.deferred).toBe(0);
  });

  it("still runs code activation and the newsletter retry after a long expiry step", async () => {
    const client = { subscribe: vi.fn(), unsubscribe: vi.fn() };
    const result = await runMinuteJob({
      db: fakeDb(sessions),
      stripe: slowStripe(10),
      newsletter: client,
      budgetMs: 40_000,
      now: MINUTE_30,
    });
    // Expiry's slice is half the budget (20 s): two sessions, three left for the next run.
    expect(result.expireHolds).toMatchObject({ released: ["cs_1", "cs_2"], deferred: 3 });
    expect(result.activateCodes).toEqual({ activated: 0, leftOff: 0, failed: 0 });
    expect(result.retryNewsletter).toEqual({ sent: 0, retryLater: 0, gaveUp: 0 });
  });

  it("starts nothing new once the whole budget is gone, and skips the hourly cleanup", async () => {
    const result = await runMinuteJob({
      db: fakeDb(sessions),
      stripe: slowStripe(1),
      budgetMs: 0,
      now: MINUTE_0,
    });
    expect(result.expireHolds).toMatchObject({ released: [], deferred: 5 });
    expect(result.cleanup).toBe("skipped");
  });

  it("runs the cleanup in the first run of the hour only (minutes 0 to 14, so a late run still counts)", async () => {
    const budget = { budgetMs: 40_000 };
    const first = await runMinuteJob({ db: fakeDb([]), stripe: slowStripe(1), now: MINUTE_0, ...budget });
    expect(first.cleanup).toEqual({ stockHolds: 0, passwordResetCodes: 0, klaviyoOutbox: 0 });
    const late = await runMinuteJob({
      db: fakeDb([]),
      stripe: slowStripe(1),
      now: new Date("2026-11-08T11:14:59Z"),
      ...budget,
    });
    expect(late.cleanup).toEqual({ stockHolds: 0, passwordResetCodes: 0, klaviyoOutbox: 0 });
    for (const now of [new Date("2026-11-08T11:15:00Z"), MINUTE_30, new Date("2026-11-08T11:45:00Z")]) {
      const other = await runMinuteJob({ db: fakeDb([]), stripe: slowStripe(1), now, ...budget });
      expect(other.cleanup).toBe("skipped");
    }
  });
});

describe("the scheduled job's failure check", () => {
  const fine: MinuteJobResult = {
    expireHolds: { released: [], completed: [], failed: [], deferred: 0 },
    activateCodes: { activated: 0, leftOff: 0, failed: 0 },
    paidWithoutOrder: "skipped",
    retryNewsletter: "skipped",
    cleanup: "skipped",
  };

  it("is false when no step failed, including skipped steps", () => {
    expect(stepsFailed(fine)).toBe(false);
    expect(
      stepsFailed({
        ...fine,
        paidWithoutOrder: { checked: 1, reported: [], stillMissing: null, incomplete: false },
        retryNewsletter: { sent: 0, retryLater: 0, gaveUp: 0 },
        cleanup: { stockHolds: 0, passwordResetCodes: 0, klaviyoOutbox: 0 },
      }),
    ).toBe(false);
  });

  it.each(["expireHolds", "activateCodes", "paidWithoutOrder", "retryNewsletter", "cleanup"] as const)(
    "is true when %s reports an error",
    (step) => {
      expect(stepsFailed({ ...fine, [step]: { error: "boom" } })).toBe(true);
    },
  );
});

describe("the scheduled job's worst case against the Lambda timeout", () => {
  // The Lambda runs for the budget plus the safety margin (infra/cron.ts: 50 s).
  const lambdaMs = DEFAULT_BUDGET_MS + SAFETY_MARGIN_MS;
  const callMs = CRON_STRIPE_OPTIONS.timeout * (1 + CRON_STRIPE_OPTIONS.maxNetworkRetries);

  // A step checks its deadline only before starting a unit of work, so the worst case is a unit that
  // starts right at the deadline and every Stripe call in it hits the timeout (and its retries).
  it("lets one expire-holds session (3 Stripe calls) started at its deadline finish in time", () => {
    expect(STEP_DEADLINE_SHARE.expireHolds * DEFAULT_BUDGET_MS + 3 * callMs).toBeLessThanOrEqual(lambdaMs);
  });

  it("lets one code activation (2 Stripe calls) started at its deadline finish in time", () => {
    expect(STEP_DEADLINE_SHARE.activateCodes * DEFAULT_BUDGET_MS + 2 * callMs).toBeLessThanOrEqual(lambdaMs);
  });

  it("lets one paid-without-order page (1 Stripe call) started at its deadline finish in time", () => {
    expect(STEP_DEADLINE_SHARE.paidWithoutOrder * DEFAULT_BUDGET_MS + callMs).toBeLessThanOrEqual(lambdaMs);
  });
});
