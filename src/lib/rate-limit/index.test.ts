import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { CONCURRENT_TEST_TIMEOUT_MS, createTestDb, databaseUrl, tag } from "@/lib/catalog/test-db";
import { rateLimitHits, type Db } from "@/lib/db";
import { consumeRateLimit, hashRateLimitKey, waitText } from "./index";

const secret = "test-rate-limit-secret-0123456789abcdef";

describe("hashRateLimitKey", () => {
  it("is deterministic, keyed, and does not contain the raw value", () => {
    const hashed = hashRateLimitKey("checkout:203.0.113.9", secret);
    expect(hashed).toMatch(/^[0-9a-f]{64}$/);
    expect(hashed).not.toContain("203");
    expect(hashRateLimitKey("checkout:203.0.113.9", secret)).toBe(hashed);
    expect(hashRateLimitKey("checkout:203.0.113.9", `${secret}x`)).not.toBe(hashed);
    expect(hashRateLimitKey("checkout:203.0.113.10", secret)).not.toBe(hashed);
  });
});

describe("waitText", () => {
  it("rounds up to whole minutes", () => {
    expect(waitText(5)).toBe("a minute");
    expect(waitText(61)).toBe("2 minutes");
    expect(waitText(600)).toBe("10 minutes");
  });
});

// Commits real rows (concurrency needs separate transactions); every key carries the run tag and
// its hashed rows are deleted again in afterAll.
describe.skipIf(!databaseUrl)("consumeRateLimit (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const run = tag();
  const used: string[] = [];
  const keyFor = (name: string) => {
    const key = `test:${name}:${run}`;
    used.push(hashRateLimitKey(key, secret));
    return key;
  };
  const rule = { limit: 3, windowSeconds: 60 };

  afterAll(async () => {
    for (const hashed of used) await testDb.delete(rateLimitHits).where(eq(rateLimitHits.key, hashed));
    await pool.end();
  });

  it("allows `limit` attempts and then blocks, with a retry hint", async () => {
    const key = keyFor("basic");
    const start = new Date();
    for (let i = 0; i < 3; i++) {
      expect(await consumeRateLimit(db, key, rule, { secret, now: start })).toEqual({ allowed: true });
    }
    const blocked = await consumeRateLimit(db, key, rule, { secret, now: new Date(start.getTime() + 10_000) });
    expect(blocked).toEqual({ allowed: false, retryAfterSeconds: 50 });
  });

  it("does not record blocked attempts, and keeps keys separate", async () => {
    const key = keyFor("separate");
    const other = keyFor("separate-other");
    for (let i = 0; i < 5; i++) await consumeRateLimit(db, key, rule, { secret });
    const rows = await testDb
      .select()
      .from(rateLimitHits)
      .where(eq(rateLimitHits.key, hashRateLimitKey(key, secret)));
    expect(rows).toHaveLength(3);
    expect((await consumeRateLimit(db, other, rule, { secret })).allowed).toBe(true);
  });

  it("allows again once the window has passed", async () => {
    const key = keyFor("expiry");
    const start = new Date();
    for (let i = 0; i < 3; i++) await consumeRateLimit(db, key, rule, { secret, now: start });
    const during = new Date(start.getTime() + 59_000);
    expect((await consumeRateLimit(db, key, rule, { secret, now: during })).allowed).toBe(false);
    const after = new Date(start.getTime() + 61_000);
    expect((await consumeRateLimit(db, key, rule, { secret, now: after })).allowed).toBe(true);
  });

  it("never lets concurrent calls exceed the limit", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
    const key = keyFor("concurrent");
    const results = await Promise.all(
      Array.from({ length: 12 }, () => consumeRateLimit(db, key, rule, { secret })),
    );
    expect(results.filter((r) => r.allowed)).toHaveLength(3);
    expect(results.filter((r) => !r.allowed)).toHaveLength(9);
    const rows = await testDb
      .select()
      .from(rateLimitHits)
      .where(eq(rateLimitHits.key, hashRateLimitKey(key, secret)));
    expect(rows).toHaveLength(3);
  });

  it("stores only the hash, never the raw key", async () => {
    const key = keyFor("hashed");
    await consumeRateLimit(db, key, rule, { secret });
    const rows = await testDb
      .select()
      .from(rateLimitHits)
      .where(eq(rateLimitHits.key, hashRateLimitKey(key, secret)));
    expect(rows).toHaveLength(1);
    expect(rows[0].key).not.toContain(run);
  });

  describe("refusal logging", () => {
    afterEach(() => vi.restoreAllMocks());

    function useKey(key: string) {
      used.push(hashRateLimitKey(key, secret));
      return key;
    }

    it("logs one rate_limited line per blocked attempt: the limit's name and a hash, never the key", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const key = useKey(`password-reset:203.0.113.77:jane+${run}@example.com`);
      for (let i = 0; i < 3; i++) await consumeRateLimit(db, key, rule, { secret });
      expect(warn).not.toHaveBeenCalled();

      await consumeRateLimit(db, key, rule, { secret });
      await consumeRateLimit(db, key, rule, { secret });
      expect(warn).toHaveBeenCalledTimes(2);
      for (const [line] of warn.mock.calls) {
        expect(String(line)).not.toMatch(/203\.0\.113|jane|example\.com/);
        expect(JSON.parse(String(line))).toEqual({
          level: "warn",
          event: "rate_limited",
          reason: "password-reset",
          clientHash: hashRateLimitKey(key, secret).slice(0, 12),
        });
      }
    });

    it("never logs an odd-looking key as the name", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const key = useKey(`203.0.113.78 ${run}`);
      for (let i = 0; i < 4; i++) await consumeRateLimit(db, key, rule, { secret });
      expect(warn).toHaveBeenCalledTimes(1);
      const line = String(warn.mock.calls[0][0]);
      expect(line).not.toContain("203.0.113");
      expect(JSON.parse(line)).toMatchObject({ event: "rate_limited", reason: "unknown" });
    });
  });
});
