import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, databaseUrl, tag } from "@/lib/catalog/test-db";
import { klaviyoOutbox, type Db } from "@/lib/db";
import { KlaviyoError, type NewsletterClient } from "./klaviyo";
import { backoffMinutes, enqueue, MAX_ATTEMPTS, processOutbox } from "./outbox";

describe("backoffMinutes", () => {
  it("doubles from one minute and stops at an hour", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map(backoffMinutes)).toEqual([1, 2, 4, 8, 16, 32, 60, 60, 60]);
  });
});

const fake = () => ({
  subscribe: vi.fn<NewsletterClient["subscribe"]>().mockResolvedValue(undefined),
  unsubscribe: vi.fn<NewsletterClient["unsubscribe"]>().mockResolvedValue(undefined),
});

describe.skipIf(!databaseUrl)("newsletter outbox (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const email = `outbox-${tag()}@example.invalid`;
  const rows = () => db.select().from(klaviyoOutbox).where(eq(klaviyoOutbox.email, email));
  /** Makes the row due now, with a chosen attempt count. */
  const makeDue = async (attempts = 0) => {
    await db
      .update(klaviyoOutbox)
      .set({ attempts, nextAttemptAt: new Date(Date.now() - 1000) })
      .where(eq(klaviyoOutbox.email, email));
  };

  beforeEach(async () => {
    await db.delete(klaviyoOutbox).where(eq(klaviyoOutbox.email, email));
  });
  afterAll(async () => {
    await db.delete(klaviyoOutbox).where(eq(klaviyoOutbox.email, email));
    await pool.end();
  });

  it("a queued request is not due until its backoff passes", async () => {
    await enqueue(db, { email, action: "subscribe", source: "Website footer" }, new KlaviyoError(503, true));
    const c = fake();
    await processOutbox(db, c);
    expect(c.subscribe).not.toHaveBeenCalledWith(email, expect.anything());
    expect((await rows())[0]).toMatchObject({ attempts: 1, lastError: "HTTP 503" });
  });

  it("deletes the row once Klaviyo accepts it", async () => {
    await enqueue(db, { email, action: "subscribe", source: "Account sign-up" }, new KlaviyoError(0, true));
    await makeDue(1);
    const c = fake();
    await processOutbox(db, c);
    expect(c.subscribe).toHaveBeenCalledWith(email, "Account sign-up");
    expect(await rows()).toHaveLength(0);
  });

  it("retries an unsubscribe through the unsubscribe call", async () => {
    await enqueue(db, { email, action: "unsubscribe", source: "Admin removal" });
    await makeDue();
    const c = fake();
    await processOutbox(db, c);
    expect(c.unsubscribe).toHaveBeenCalledWith(email);
    expect(await rows()).toHaveLength(0);
  });

  it("a temporary failure bumps attempts and pushes the next try out", async () => {
    await enqueue(db, { email, action: "subscribe", source: "Website footer" });
    await makeDue(2);
    const c = fake();
    c.subscribe.mockRejectedValue(new KlaviyoError(429, true));
    const before = Date.now();
    await processOutbox(db, c);
    const [row] = await rows();
    expect(row.attempts).toBe(3);
    expect(row.lastError).toBe("HTTP 429");
    expect(row.nextAttemptAt.getTime()).toBeGreaterThan(before + 3 * 60_000);
  });

  it("keeps the row and reports after the last attempt; later runs leave it alone", async () => {
    await enqueue(db, { email, action: "subscribe", source: "Website footer" });
    await makeDue(MAX_ATTEMPTS - 1);
    const c = fake();
    c.subscribe.mockRejectedValue(new KlaviyoError(500, true));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await processOutbox(db, c);
    expect(error.mock.calls.flat().join(" ")).not.toContain("example.invalid");
    error.mockRestore();
    expect((await rows())[0].attempts).toBe(MAX_ATTEMPTS);

    await makeDue(MAX_ATTEMPTS);
    const again = fake();
    await processOutbox(db, again);
    expect(again.subscribe).not.toHaveBeenCalledWith(email, expect.anything());
    expect(await rows()).toHaveLength(1);
  });

  it("a permanent refusal stops retrying straight away", async () => {
    await enqueue(db, { email, action: "subscribe", source: "Website footer" });
    await makeDue();
    const c = fake();
    c.subscribe.mockRejectedValue(new KlaviyoError(400, false));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await processOutbox(db, c);
    error.mockRestore();
    expect(result.gaveUp).toBeGreaterThanOrEqual(1);
    expect((await rows())[0]).toMatchObject({ attempts: MAX_ATTEMPTS, lastError: "HTTP 400" });
  });
});
