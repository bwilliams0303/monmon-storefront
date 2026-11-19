import { afterAll, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  createTestDb,
  databaseUrl,
  products,
  stockHolds,
  tag,
  variants,
  type TestTx,
} from "@/lib/catalog/test-db";
import type { Db } from "@/lib/db";
import { loadSecrets } from "../lib/secrets/load.ts";
import { expireLapsedHolds, handler, jobEnv, type ExpireStripe } from "./expire-holds";

vi.mock("../lib/secrets/load.ts", () => ({ loadSecrets: vi.fn(async () => {}) }));

describe("handler (secrets)", () => {
  it("loads secrets before reading its environment", async () => {
    vi.mocked(loadSecrets).mockRejectedValueOnce(new Error("Could not load secrets from Parameter Store: missing X"));
    await expect(handler()).rejects.toThrow("Could not load secrets");
  });
});

describe("jobEnv (Stripe key per stage)", () => {
  const parse = (extra: Record<string, string>) =>
    jobEnv.safeParse({ DATABASE_URL: "postgres://localhost/monmon", ...extra });

  it("accepts a live key in production", () => {
    expect(parse({ APP_STAGE: "production", STRIPE_SECRET_KEY: "sk_live_abc" }).success).toBe(true);
  });

  it("accepts a restricted key only in the matching mode", () => {
    expect(parse({ APP_STAGE: "production", STRIPE_SECRET_KEY: "rk_live_abc" }).success).toBe(true);
    expect(parse({ APP_STAGE: "production", STRIPE_SECRET_KEY: "rk_test_abc" }).success).toBe(false);
    expect(parse({ APP_STAGE: "staging", STRIPE_SECRET_KEY: "rk_test_abc" }).success).toBe(true);
    expect(parse({ APP_STAGE: "staging", STRIPE_SECRET_KEY: "rk_live_abc" }).success).toBe(false);
    expect(
      parse({ APP_STAGE: "production", PAYMENTS_TEST_MODE: "true", STRIPE_SECRET_KEY: "rk_live_abc" }).success,
    ).toBe(false);
  });

  it("rejects a test key in production", () => {
    const result = parse({ APP_STAGE: "production", STRIPE_SECRET_KEY: "sk_test_abc" });
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain("sk_live_");
  });

  it("rejects a live key in staging", () => {
    const result = parse({ APP_STAGE: "staging", STRIPE_SECRET_KEY: "sk_live_abc" });
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain("sk_test_");
  });

  it("accepts a test key in development", () => {
    expect(parse({ APP_STAGE: "development", STRIPE_SECRET_KEY: "sk_test_abc" }).success).toBe(true);
  });

  describe("PAYMENTS_TEST_MODE", () => {
    it("accepts a test key in production when it is true", () => {
      const ok = parse({ APP_STAGE: "production", PAYMENTS_TEST_MODE: "true", STRIPE_SECRET_KEY: "sk_test_abc" });
      expect(ok.success).toBe(true);
    });

    it("refuses a live key in production when it is true", () => {
      const result = parse({ APP_STAGE: "production", PAYMENTS_TEST_MODE: "true", STRIPE_SECRET_KEY: "sk_live_abc" });
      expect(result.success).toBe(false);
      expect(JSON.stringify(result.error?.issues)).toContain(
        "sk_test_ or rk_test_ when APP_STAGE is production and PAYMENTS_TEST_MODE is true",
      );
    });

    it("still requires a live key in production when it is false or unset", () => {
      const off = parse({ APP_STAGE: "production", PAYMENTS_TEST_MODE: "false", STRIPE_SECRET_KEY: "sk_test_abc" });
      expect(off.success).toBe(false);
      expect(parse({ APP_STAGE: "production", PAYMENTS_TEST_MODE: "false", STRIPE_SECRET_KEY: "sk_live_abc" }).success).toBe(true);
    });

    it("does not change staging or development", () => {
      for (const stage of ["staging", "development"]) {
        expect(parse({ APP_STAGE: stage, PAYMENTS_TEST_MODE: "true", STRIPE_SECRET_KEY: "sk_test_abc" }).success).toBe(true);
        expect(parse({ APP_STAGE: stage, PAYMENTS_TEST_MODE: "true", STRIPE_SECRET_KEY: "sk_live_abc" }).success).toBe(false);
      }
    });

    it("rejects a value that is not true or false", () => {
      expect(parse({ APP_STAGE: "production", PAYMENTS_TEST_MODE: "yes", STRIPE_SECRET_KEY: "sk_live_abc" }).success).toBe(false);
    });
  });

  it("treats an unset stage like development", () => {
    const unset = parse({ STRIPE_SECRET_KEY: "sk_test_abc" });
    expect(unset.success).toBe(true);
    expect(unset.data?.APP_STAGE).toBe("development");
    expect(parse({ STRIPE_SECRET_KEY: "sk_live_abc" }).success).toBe(false);
  });
});

// Every test runs in a transaction that is rolled back, so nothing is left behind and
// other tests (or dev data) are never changed.
describe.skipIf(!databaseUrl)("expireLapsedHolds (integration)", () => {
  const { pool, inRollback } = createTestDb();
  const run = tag();

  afterAll(async () => {
    await pool.end();
  });

  let counter = 0;
  async function makeHold(
    tx: TestTx,
    options: { lapsed: boolean; session?: boolean },
  ) {
    const n = ++counter;
    const [product] = await tx
      .insert(products)
      .values({ slug: `test-expire-${run}-${n}`, name: `Expire test ${n}`, status: "active" })
      .returning();
    const [variant] = await tx
      .insert(variants)
      .values({
        productId: product.id,
        sku: `EXP-${run}-${n}`,
        size: "M",
        color: "Black",
        priceCents: 2500,
        stock: 5,
      })
      .returning();
    const sessionId = options.session === false ? null : `cs_test_${run}_${n}`;
    const [hold] = await tx
      .insert(stockHolds)
      .values({
        variantId: variant.id,
        quantity: 1,
        stripeCheckoutSessionId: sessionId,
        expiresAt: options.lapsed
          ? sql`now() - interval '1 minute'`
          : sql`now() + interval '10 minutes'`,
      })
      .returning();
    return { hold, sessionId };
  }

  const statusOf = async (tx: TestTx, holdId: number) =>
    (await tx.select().from(stockHolds).where(eq(stockHolds.id, holdId)))[0].status;

  /**
   * `statuses` maps a session id to what successive retrieve calls return (the last
   * one repeats). Any other session (stray dev data) reports "complete" so it is left alone.
   */
  function fakeStripe(statuses: Record<string, string[]>, expireError?: Error) {
    const calls = new Map<string, number>();
    const retrieve = vi.fn(async (id: string) => {
      const list = statuses[id] ?? ["complete"];
      const n = calls.get(id) ?? 0;
      calls.set(id, n + 1);
      return { status: list[Math.min(n, list.length - 1)] };
    });
    const expire = vi.fn(async (id: string) => {
      void id;
      if (expireError) throw expireError;
      return { status: "expired" };
    });
    const stripe = { checkout: { sessions: { retrieve, expire } } } as unknown as ExpireStripe;
    return { stripe, retrieve, expire };
  }

  it("expires an open session and releases its lapsed hold", () =>
    inRollback(async (tx) => {
      const { hold, sessionId } = await makeHold(tx, { lapsed: true });
      const { stripe, expire } = fakeStripe({ [sessionId!]: ["open"] });

      const result = await expireLapsedHolds({ db: tx as unknown as Db, stripe });

      expect(result.released).toContain(sessionId);
      expect(expire).toHaveBeenCalledWith(sessionId);
      expect(await statusOf(tx, hold.id)).toBe("released");
    }));

  it("releases the hold of a session Stripe already expired, without expiring it again", () =>
    inRollback(async (tx) => {
      const { hold, sessionId } = await makeHold(tx, { lapsed: true });
      const { stripe, expire } = fakeStripe({ [sessionId!]: ["expired"] });

      await expireLapsedHolds({ db: tx as unknown as Db, stripe });

      expect(expire).not.toHaveBeenCalled();
      expect(await statusOf(tx, hold.id)).toBe("released");
    }));

  it("leaves a completed session's holds alone (the webhook owns them)", () =>
    inRollback(async (tx) => {
      const { hold, sessionId } = await makeHold(tx, { lapsed: true });
      const { stripe, expire } = fakeStripe({ [sessionId!]: ["complete"] });

      const result = await expireLapsedHolds({ db: tx as unknown as Db, stripe });

      expect(result.completed).toContain(sessionId);
      expect(expire).not.toHaveBeenCalled();
      expect(await statusOf(tx, hold.id)).toBe("active");
    }));

  it("leaves the hold alone if the shopper paid while we were expiring", () =>
    inRollback(async (tx) => {
      const { hold, sessionId } = await makeHold(tx, { lapsed: true });
      // Open when first looked at, complete when looked at again after expire failed.
      const { stripe } = fakeStripe(
        { [sessionId!]: ["open", "complete"] },
        new Error("session is complete"),
      );

      await expireLapsedHolds({ db: tx as unknown as Db, stripe });

      expect(await statusOf(tx, hold.id)).toBe("active");
    }));

  it("keeps the hold and reports failure when Stripe cannot expire an open session", () =>
    inRollback(async (tx) => {
      const { hold, sessionId } = await makeHold(tx, { lapsed: true });
      const { stripe } = fakeStripe({ [sessionId!]: ["open"] }, new Error("stripe is down"));
      const error = vi.spyOn(console, "error").mockImplementation(() => {});

      const result = await expireLapsedHolds({ db: tx as unknown as Db, stripe });

      error.mockRestore();
      expect(result.failed).toContain(sessionId);
      expect(await statusOf(tx, hold.id)).toBe("active");
    }));

  it("ignores holds that have not lapsed yet and holds without a session", () =>
    inRollback(async (tx) => {
      const live = await makeHold(tx, { lapsed: false });
      const noSession = await makeHold(tx, { lapsed: true, session: false });
      const { stripe, retrieve } = fakeStripe({ [live.sessionId!]: ["open"] });

      await expireLapsedHolds({ db: tx as unknown as Db, stripe });

      expect(retrieve).not.toHaveBeenCalledWith(live.sessionId);
      expect(await statusOf(tx, live.hold.id)).toBe("active");
      expect(await statusOf(tx, noSession.hold.id)).toBe("active");
    }));
});
