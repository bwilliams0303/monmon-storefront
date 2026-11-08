import { afterAll, describe, expect, it } from "vitest";
import { inArray, like } from "drizzle-orm";
import {
  createTestDb,
  databaseUrl,
  products,
  stockHolds,
  tag,
  variants,
} from "@/lib/catalog/test-db";
import { klaviyoOutbox, passwordResetCodes, type Db } from "@/lib/db";
import { MAX_ATTEMPTS } from "@/lib/newsletter/outbox";
import { cleanupDeadRows, CLEANUP_BATCH_SIZE, DEAD_ROW_DAYS, GAVE_UP_OUTBOX_DAYS } from "./cleanup";

const DAY_MS = 24 * 60 * 60 * 1000;

// Rows are committed and tagged, then deleted in afterAll (cleanupDeadRows is global, so every
// assertion looks only at this run's rows, which are far older than any real dead row).
describe.skipIf(!databaseUrl)("cleanupDeadRows (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const run = tag();
  const email = (n: number) => `cleanup-${run}-${n}@example.com`;
  const now = new Date();
  const daysAgo = (days: number) => new Date(now.getTime() - days * DAY_MS);

  afterAll(async () => {
    await testDb.delete(products).where(like(products.slug, `test-cleanup-${run}%`));
    await testDb.delete(passwordResetCodes).where(like(passwordResetCodes.email, `cleanup-${run}-%`));
    await testDb.delete(klaviyoOutbox).where(like(klaviyoOutbox.email, `cleanup-${run}-%`));
    await pool.end();
  });

  async function makeVariant() {
    const [product] = await testDb
      .insert(products)
      .values({ slug: `test-cleanup-${run}`, name: "Cleanup test", status: "active" })
      .returning();
    const [variant] = await testDb
      .insert(variants)
      .values({ productId: product.id, sku: `CLN-${run}`, size: "M", color: "Black", priceCents: 100, stock: 5 })
      .returning();
    return variant;
  }

  it("deletes only clearly dead rows, and only old enough ones", async () => {
    const variant = await makeVariant();
    const hold = (
      status: "active" | "released" | "converted",
      options: { createdDaysAgo: number; expiresDaysAgo: number; session?: string },
    ) => ({
      variantId: variant.id,
      quantity: 1,
      status,
      stripeCheckoutSessionId: options.session ?? null,
      createdAt: daysAgo(options.createdDaysAgo),
      expiresAt: daysAgo(options.expiresDaysAgo),
    });
    const holds = await testDb
      .insert(stockHolds)
      .values([
        hold("released", { createdDaysAgo: DEAD_ROW_DAYS + 1, expiresDaysAgo: DEAD_ROW_DAYS + 1, session: "cs_a" }), // 0: dead
        hold("active", { createdDaysAgo: DEAD_ROW_DAYS + 1, expiresDaysAgo: DEAD_ROW_DAYS + 1 }), // 1: never stamped, lapsed
        hold("released", { createdDaysAgo: DEAD_ROW_DAYS - 1, expiresDaysAgo: DEAD_ROW_DAYS - 1, session: "cs_b" }), // 2: too new
        hold("active", { createdDaysAgo: DEAD_ROW_DAYS + 1, expiresDaysAgo: DEAD_ROW_DAYS + 1, session: "cs_c" }), // 3: has a session
        hold("active", { createdDaysAgo: DEAD_ROW_DAYS + 1, expiresDaysAgo: -1 }), // 4: still unexpired
        hold("converted", { createdDaysAgo: DEAD_ROW_DAYS + 1, expiresDaysAgo: DEAD_ROW_DAYS + 1, session: "cs_d" }), // 5: order record
      ])
      .returning({ id: stockHolds.id });

    await testDb.insert(passwordResetCodes).values([
      { email: email(1), codeHash: "h", expiresAt: daysAgo(DEAD_ROW_DAYS + 1), createdAt: daysAgo(DEAD_ROW_DAYS + 1), usedAt: daysAgo(DEAD_ROW_DAYS + 1) },
      { email: email(2), codeHash: "h", expiresAt: daysAgo(DEAD_ROW_DAYS + 1), createdAt: daysAgo(DEAD_ROW_DAYS + 1) },
      { email: email(3), codeHash: "h", expiresAt: daysAgo(DEAD_ROW_DAYS - 1), createdAt: daysAgo(DEAD_ROW_DAYS - 1) },
      { email: email(4), codeHash: "h", expiresAt: daysAgo(-1) },
    ]);

    await testDb.insert(klaviyoOutbox).values([
      { email: email(1), action: "subscribe", source: "s", attempts: MAX_ATTEMPTS, createdAt: daysAgo(GAVE_UP_OUTBOX_DAYS + 1) }, // dead
      { email: email(2), action: "subscribe", source: "s", attempts: MAX_ATTEMPTS, createdAt: daysAgo(GAVE_UP_OUTBOX_DAYS - 1) }, // admin may still look
      { email: email(3), action: "subscribe", source: "s", attempts: MAX_ATTEMPTS, createdAt: daysAgo(40) }, // 30 days is not enough
      { email: email(4), action: "subscribe", source: "s", attempts: 3, createdAt: daysAgo(GAVE_UP_OUTBOX_DAYS + 1) }, // still retrying
    ]);

    const result = await cleanupDeadRows(db, now);
    expect(result.stockHolds).toBeGreaterThanOrEqual(2);

    const left = await testDb
      .select({ id: stockHolds.id })
      .from(stockHolds)
      .where(inArray(stockHolds.id, holds.map((h) => h.id)));
    expect(left.map((h) => h.id).sort()).toEqual([holds[2].id, holds[3].id, holds[4].id, holds[5].id].sort());

    const codes = await testDb
      .select({ email: passwordResetCodes.email })
      .from(passwordResetCodes)
      .where(like(passwordResetCodes.email, `cleanup-${run}-%`));
    expect(codes.map((c) => c.email).sort()).toEqual([email(3), email(4)]);

    const outbox = await testDb
      .select({ email: klaviyoOutbox.email })
      .from(klaviyoOutbox)
      .where(like(klaviyoOutbox.email, `cleanup-${run}-%`));
    expect(outbox.map((o) => o.email).sort()).toEqual([email(2), email(3), email(4)]);
  });

  it("deletes at most one batch per table per run, and the rest on the next run", async () => {
    const old = daysAgo(DEAD_ROW_DAYS + 5);
    await testDb.insert(passwordResetCodes).values(
      Array.from({ length: CLEANUP_BATCH_SIZE + 5 }, (_, i) => ({
        email: email(100 + i),
        codeHash: "h",
        expiresAt: old,
        createdAt: old,
      })),
    );
    const first = await cleanupDeadRows(db, now);
    expect(first.passwordResetCodes).toBe(CLEANUP_BATCH_SIZE);
    const second = await cleanupDeadRows(db, now);
    expect(second.passwordResetCodes).toBeGreaterThanOrEqual(5);
    expect(second.passwordResetCodes).toBeLessThanOrEqual(CLEANUP_BATCH_SIZE);
  });
});
