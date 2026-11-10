import { readFileSync } from "node:fs";
import { eq, inArray, like } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createTestDb, databaseUrl, tag } from "@/lib/catalog/test-db";
import { discountCodes, orders, type Db } from "@/lib/db";
import { runMinuteJob } from "./expire-holds";

describe("the per-minute job stays a standalone Lambda", () => {
  it("imports nothing that needs Next.js", () => {
    const source = readFileSync(new URL("./expire-holds.ts", import.meta.url), "utf8");
    const imports = source.split("\n").filter((line) => /^\s*import .* from /.test(line));
    for (const line of imports) {
      if (line.includes("import type")) continue;
      expect(line, "server-only module").not.toMatch(/server-only|"@\/|"\.\.\/lib\/(env|stripe)"|"\.\.\/lib\/db"/);
    }
  });
});

/** A database whose queries resolve to nothing, or throw, depending on the step. */
function fakeDb(options: { expireFails?: boolean; activateFails?: boolean }) {
  const chain: Record<string, unknown> = {};
  for (const name of ["from", "leftJoin", "where", "orderBy"]) chain[name] = () => chain;
  chain.limit = async () => [];
  return {
    selectDistinct: () => {
      if (options.expireFails) throw new Error("expire step is broken");
      return chain;
    },
    select: () => {
      if (options.activateFails) throw new Error("activate step is broken");
      return chain;
    },
  } as unknown as Db;
}

/** Not minute 0, so the hourly cleanup does not run against the fake database. */
const QUIET_MINUTE = new Date("2026-11-08T10:30:00Z");

const noStripe = {
  checkout: { sessions: { retrieve: vi.fn(), expire: vi.fn() } },
  coupons: { create: vi.fn(), del: vi.fn() },
  promotionCodes: { create: vi.fn(), update: vi.fn(), list: vi.fn() },
} as never;

describe("runMinuteJob", () => {
  it("runs both steps and reports their results", async () => {
    const result = await runMinuteJob({ db: fakeDb({}), stripe: noStripe, now: QUIET_MINUTE });
    expect(result.expireHolds).toEqual({ released: [], completed: [], failed: [], deferred: 0 });
    expect(result.activateCodes).toEqual({ activated: 0, leftOff: 0, failed: 0 });
  });

  it("retries newsletter requests only when a Klaviyo client is given", async () => {
    const without = await runMinuteJob({ db: fakeDb({}), stripe: noStripe, now: QUIET_MINUTE });
    expect(without.retryNewsletter).toBe("skipped");
    const client = { subscribe: vi.fn(), unsubscribe: vi.fn() };
    const withClient = await runMinuteJob({ db: fakeDb({}), stripe: noStripe, newsletter: client, now: QUIET_MINUTE });
    expect(withClient.retryNewsletter).toEqual({ sent: 0, retryLater: 0, gaveUp: 0 });
  });

  it("skips the paid-without-order check without a stage and off the 5-minute minutes", async () => {
    const list = vi.fn();
    const stripe = { ...(noStripe as object), checkout: { sessions: { retrieve: vi.fn(), expire: vi.fn(), list } } } as never;
    const noStage = await runMinuteJob({ db: fakeDb({}), stripe, now: new Date("2026-11-08T10:35:00Z") });
    expect(noStage.paidWithoutOrder).toBe("skipped");
    const offMinute = await runMinuteJob({ db: fakeDb({}), stripe, stage: "development", now: new Date("2026-11-08T10:32:00Z") });
    expect(offMinute.paidWithoutOrder).toBe("skipped");
    expect(list).not.toHaveBeenCalled();
  });

  it("runs the paid-without-order check on a 5-minute minute and records its result", async () => {
    const list = vi.fn(async () => ({ data: [], has_more: false }));
    const stripe = { ...(noStripe as object), checkout: { sessions: { retrieve: vi.fn(), expire: vi.fn(), list } } } as never;
    const result = await runMinuteJob({ db: fakeDb({}), stripe, stage: "development", now: QUIET_MINUTE });
    expect(list).toHaveBeenCalledTimes(1);
    expect(result.paidWithoutOrder).toEqual({ checked: 0, reported: [], stillMissing: null, incomplete: false });
  });

  it("records a failure of the check itself as a step error and still runs the later steps", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const list = vi.fn().mockRejectedValue(new Error("stripe is down"));
    const stripe = { ...(noStripe as object), checkout: { sessions: { retrieve: vi.fn(), expire: vi.fn(), list } } } as never;
    const client = { subscribe: vi.fn(), unsubscribe: vi.fn() };
    const result = await runMinuteJob({ db: fakeDb({}), stripe, stage: "development", newsletter: client, now: QUIET_MINUTE });
    error.mockRestore();
    expect(result.paidWithoutOrder).toEqual({ error: "stripe is down" });
    expect(result.retryNewsletter).toEqual({ sent: 0, retryLater: 0, gaveUp: 0 });
  });

  it("still switches codes on when expiring holds throws", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await runMinuteJob({ db: fakeDb({ expireFails: true }), stripe: noStripe, now: QUIET_MINUTE });
    error.mockRestore();
    expect(result.expireHolds).toEqual({ error: "expire step is broken" });
    expect(result.activateCodes).toEqual({ activated: 0, leftOff: 0, failed: 0 });
  });

  it("still expires holds when switching codes on throws", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await runMinuteJob({ db: fakeDb({ activateFails: true }), stripe: noStripe, now: QUIET_MINUTE });
    error.mockRestore();
    expect(result.expireHolds).toEqual({ released: [], completed: [], failed: [], deferred: 0 });
    expect(result.activateCodes).toEqual({ error: "activate step is broken" });
  });
});

describe.skipIf(!databaseUrl)("runMinuteJob activates thank-you codes (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const run = tag();
  const sessionPrefix = `cs_test_min_${run}_`;

  afterAll(async () => {
    const mine = await testDb
      .select({ id: orders.id })
      .from(orders)
      .where(like(orders.stripeCheckoutSessionId, `${sessionPrefix}%`));
    const ids = mine.map((o) => o.id);
    if (ids.length > 0) await testDb.delete(discountCodes).where(inArray(discountCodes.sourceOrderId, ids));
    await testDb.delete(orders).where(like(orders.stripeCheckoutSessionId, `${sessionPrefix}%`));
    await pool.end();
  });

  it("switches on a code whose start time has passed, in Stripe and in the database", async () => {
    const [order] = await testDb
      .insert(orders)
      .values({
        stripeCheckoutSessionId: `${sessionPrefix}1`,
        email: "b@example.com",
        subtotalCents: 100,
        totalCents: 100,
      })
      .returning({ id: orders.id });
    const [code] = await testDb
      .insert(discountCodes)
      .values({
        code: `TESTM${run.toUpperCase()}1`,
        kind: "thank_you",
        sourceOrderId: order.id,
        stripePromotionCodeId: `promo_min_${run}`,
        stripeCouponId: `coupon_min_${run}`,
        percentOff: 10,
        maxRedemptions: 1,
        active: false,
        activatesAt: new Date(Date.now() - 1000),
      })
      .returning();
    const update = vi.fn(async (id: string) => ({ id }));
    const stripe = {
      checkout: { sessions: { retrieve: vi.fn(async () => ({ status: "complete" })), expire: vi.fn() } },
      coupons: { create: vi.fn(), del: vi.fn() },
      promotionCodes: { create: vi.fn(), update, list: vi.fn() },
    } as never;

    const result = await runMinuteJob({ db, stripe });

    expect(update).toHaveBeenCalledWith(`promo_min_${run}`, { active: true });
    expect("activated" in result.activateCodes && result.activateCodes.activated).toBeGreaterThanOrEqual(1);
    const [saved] = await testDb.select().from(discountCodes).where(eq(discountCodes.id, code.id));
    expect(saved.active).toBe(true);
  });
});
