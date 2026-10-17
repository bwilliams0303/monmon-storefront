import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, like } from "drizzle-orm";
import { CONCURRENT_TEST_TIMEOUT_MS, createTestDb, databaseUrl, tag } from "@/lib/catalog/test-db";
import { orderItems, orders, type Db } from "@/lib/db";
import type { EmailMessage } from "@/lib/email";
import { OVERSOLD_REASON_PREFIX } from "./create";
import { finalizeOrder, type OrdersStripe } from "./finalize";

// The thank-you offer is one row shared by every test, so the real issuing (tested in
// lib/discounts/one-time.test.ts) is replaced here; this file tests how finalize uses it.
const issueThankYouCode = vi.fn();
vi.mock("@/lib/discounts/one-time", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/discounts/one-time")>()),
  issueThankYouCode: (...args: unknown[]) => issueThankYouCode(...args),
}));

const MINUTE = 60 * 1000;

describe.skipIf(!databaseUrl)("the thank-you code in the confirmation email (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const run = tag();
  const sessionPrefix = `cs_test_fin_${run}_`;
  let counter = 0;

  afterAll(async () => {
    await testDb.delete(orders).where(like(orders.stripeCheckoutSessionId, `${sessionPrefix}%`));
    await pool.end();
  });

  beforeEach(() => {
    issueThankYouCode.mockReset();
  });

  async function makeOrder(values: Partial<typeof orders.$inferInsert> = {}) {
    const [order] = await testDb
      .insert(orders)
      .values({
        stripeCheckoutSessionId: `${sessionPrefix}${++counter}`,
        stripePaymentIntentId: `pi_test_fin_${run}_${counter}`,
        email: "buyer@example.com",
        subtotalCents: 5000,
        totalCents: 5800,
        ...values,
      })
      .returning();
    await testDb.insert(orderItems).values({
      orderId: order.id,
      productName: "Test Tee",
      variantLabel: "Black / M",
      sku: "FIN-1",
      unitPriceCents: 2500,
      quantity: 2,
    });
    return order;
  }

  function setup() {
    const sendEmail = vi.fn(async (message: EmailMessage) => void message);
    const refunds = { create: vi.fn(async () => ({ id: "re_test_1" })) };
    const stripe = { refunds } as unknown as OrdersStripe;
    return { sendEmail, refunds, deps: { db, stripe, sendEmail } };
  }

  const issued = (activatesAt: Date) => ({
    id: 1,
    code: "THANKS7K2M9XQA",
    percentOff: 10,
    amountOffCents: null,
    expiresAt: new Date(activatesAt.getTime() + 60 * 24 * 60 * MINUTE),
    activatesAt,
  });

  it("issues the code to start when the cancel window ends, and shows it in the email", async () => {
    const order = await makeOrder();
    issueThankYouCode.mockImplementation(async (_deps, input: { activatesAt: Date }) =>
      issued(input.activatesAt),
    );
    const { deps, sendEmail } = setup();

    await finalizeOrder(order.id, deps);

    expect(issueThankYouCode).toHaveBeenCalledTimes(1);
    const [calledDeps, input] = issueThankYouCode.mock.calls[0];
    expect(calledDeps.db).toBe(db);
    expect(input).toEqual({ orderId: order.id, activatesAt: new Date(order.createdAt.getTime() + 60 * MINUTE) });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const email = sendEmail.mock.calls[0][0];
    expect(email.html).toContain("THANKS7K2M9XQA");
    expect(email.text).toContain("10% off your next order");
    expect(email.text).toContain("One use. It works from");
  });

  it("still sends the confirmation, without the code, when issuing the code fails", async () => {
    const order = await makeOrder();
    issueThankYouCode.mockRejectedValue(new Error("Stripe is down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { deps, sendEmail } = setup();

    await finalizeOrder(order.id, deps);

    expect(sendEmail).toHaveBeenCalledTimes(1);
    const email = sendEmail.mock.calls[0][0];
    expect(email.subject).toBe(`Your Mon Mon order MM-${order.id}`);
    expect(email.html).not.toContain("THANKS");
    expect(email.html).not.toContain("thank-you");
    expect((await testDb.select().from(orders).where(eq(orders.id, order.id)))[0].confirmationEmailSentAt).not.toBeNull();
    vi.restoreAllMocks();
  });

  it("sends a plain confirmation when the offer is switched off", async () => {
    const order = await makeOrder();
    issueThankYouCode.mockResolvedValue(null);
    const { deps, sendEmail } = setup();

    await finalizeOrder(order.id, deps);

    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].html).not.toContain("thank-you");
  });

  it("does not issue a code for an oversold (refunded) order", async () => {
    const order = await makeOrder({
      paymentStatus: "refunded",
      fulfillmentStatus: "canceled",
      needsAttention: true,
      attentionReason: `${OVERSOLD_REASON_PREFIX}: payment completed but variant 1 was out of stock.`,
    });
    const { deps, sendEmail, refunds } = setup();

    await finalizeOrder(order.id, deps);

    expect(issueThankYouCode).not.toHaveBeenCalled();
    expect(refunds.create).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].subject).toContain("was refunded");
  });

  it("issues the code only once even if finalize runs again (the email is claimed once)", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
    const order = await makeOrder();
    issueThankYouCode.mockImplementation(async (_deps, input: { activatesAt: Date }) =>
      issued(input.activatesAt),
    );
    const { deps, sendEmail } = setup();

    await Promise.all([finalizeOrder(order.id, deps), finalizeOrder(order.id, deps), finalizeOrder(order.id, deps)]);

    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(issueThankYouCode).toHaveBeenCalledTimes(1);
  });
});
