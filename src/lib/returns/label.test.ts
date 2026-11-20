import { eq, like } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { CONCURRENT_TEST_TIMEOUT_MS, createTestDb, databaseUrl, tag } from "@/lib/catalog/test-db";
import { orders, packagePresets, returnLabels, type Db } from "@/lib/db";
import type { ShippoClient } from "@/lib/shipping/shippo";
import { emailReturnLabel, finishReturnLabel, listReturnLabels, resendReturnLabelEmail } from "./label";

describe.skipIf(!databaseUrl)("prepaid return labels (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const run = tag();
  const sessionPrefix = `cs_test_rl_${run}_`;
  let counter = 0;
  let presetId: number | null = null;

  afterAll(async () => {
    await testDb.delete(orders).where(like(orders.stripeCheckoutSessionId, `${sessionPrefix}%`));
    if (presetId !== null) await testDb.delete(packagePresets).where(eq(packagePresets.id, presetId));
    await pool.end();
  });

  async function makeOrder(options: { fulfillment?: "shipped" | "unfulfilled"; address?: boolean } = {}) {
    const n = ++counter;
    if (presetId === null) {
      // The order points at its own package, so the shop's real default is never needed.
      const [preset] = await testDb
        .insert(packagePresets)
        .values({ name: `Return test box ${run}`, lengthIn: 10, widthIn: 8, heightIn: 4, weightOz: 16 })
        .returning();
      presetId = preset.id;
    }
    const [order] = await testDb
      .insert(orders)
      .values({
        stripeCheckoutSessionId: `${sessionPrefix}${n}`,
        email: "buyer@example.com",
        subtotalCents: 1000,
        totalCents: 1000,
        fulfillmentStatus: options.fulfillment ?? "shipped",
        packagePresetId: presetId,
        shippingAddress:
          options.address === false
            ? null
            : { name: "Pat Buyer", line1: "1 Test Lane", city: "Orem", state: "UT", postalCode: "84057", country: "US" },
      })
      .returning();
    return order;
  }

  function fakeShippo(options: { failRates?: number; pending?: boolean; labelUrl?: string; trackingUrl?: string } = {}) {
    let failRates = options.failRates ?? 0;
    const getRates = vi.fn(async (input: { isReturn?: boolean }) => {
      void input;
      await new Promise((resolve) => setTimeout(resolve, 5));
      if (failRates > 0) {
        failRates--;
        throw new Error("Shippo is down");
      }
      return [
        { id: "rate_ups", provider: "UPS", service: "Ground", amountCents: 707, estimatedDays: 3 },
        { id: "rate_usps", provider: "USPS", service: "Ground Advantage", amountCents: 657, estimatedDays: 4 },
      ];
    });
    const buyLabel = vi.fn(async (rateId: string) => {
      return {
        transactionId: `tx_${run}_${++counter}`,
        status: options.pending ? ("PENDING" as const) : ("SUCCESS" as const),
        trackingNumber: options.pending ? null : "9201TRACK",
        trackingUrl: options.pending ? null : (options.trackingUrl ?? "https://tools.usps.com/go/TrackConfirmAction?tLabels=9201TRACK"),
        labelUrl: options.pending ? null : (options.labelUrl ?? "https://deliver.goshippo.com/label.pdf"),
        messages: [],
        rateId,
      };
    });
    const getTransaction = vi.fn(async (transactionId: string) => ({
      transactionId,
      status: "SUCCESS" as const,
      trackingNumber: "9201TRACK",
      trackingUrl: "https://tools.usps.com/go/TrackConfirmAction?tLabels=9201TRACK",
      labelUrl: "https://deliver.goshippo.com/label.pdf",
      messages: [],
      rateId: "rate_usps",
    }));
    return { shippo: { getRates, buyLabel, getTransaction, getRate: vi.fn() } as unknown as ShippoClient, getRates, buyLabel, getTransaction };
  }

  it("buys the cheapest USPS return label in the order's package and emails it", async () => {
    const order = await makeOrder();
    const { shippo, getRates, buyLabel } = fakeShippo();
    const sendEmail = vi.fn(async (message: unknown) => void message);

    const result = await emailReturnLabel({ orderId: order.id, requestId: crypto.randomUUID() }, "admin@example.com", { db, shippo, sendEmail });

    expect(result).toMatchObject({ ok: true });
    expect(getRates).toHaveBeenCalledTimes(1);
    expect(getRates.mock.calls[0][0]).toMatchObject({
      isReturn: true,
      to: { name: "Pat Buyer", street1: "1 Test Lane", zip: "84057" },
      parcel: { length: 10, width: 8, height: 4, weightOz: 16 },
    });
    expect(buyLabel).toHaveBeenCalledWith("rate_usps", expect.any(String));
    const [label] = await listReturnLabels(db, order.id);
    expect(label).toMatchObject({
      carrier: "USPS",
      service: "Ground Advantage",
      costCents: 657,
      trackingNumber: "9201TRACK",
      labelUrl: "https://deliver.goshippo.com/label.pdf",
      adminEmail: "admin@example.com",
      claimedAt: null,
    });
    expect(label.emailSentAt).not.toBeNull();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const message = sendEmail.mock.calls[0][0] as { to: string; subject: string; text: string };
    expect(message.to).toBe("buyer@example.com");
    expect(message.subject).toMatch(/prepaid return label/);
    expect(message.text).toContain("https://deliver.goshippo.com/label.pdf");
    expect(message.text).toContain("9201TRACK");
    expect(message.text).not.toMatch(/reply to this email/i);
  });

  it("sends a label for any approved return: the order's reason does not matter", async () => {
    // Label purchase never looks at why the customer is returning; the admin pressing the button is the approval.
    const order = await makeOrder();
    const { shippo, getRates } = fakeShippo();
    const sendEmail = vi.fn(async (message: unknown) => void message);
    const result = await emailReturnLabel({ orderId: order.id, requestId: crypto.randomUUID() }, "admin@example.com", { db, shippo, sendEmail });
    expect(result).toMatchObject({ ok: true });
    expect(getRates.mock.calls[0][0]).toMatchObject({ isReturn: true });
    const message = sendEmail.mock.calls[0][0] as { text: string };
    expect(message.text).toMatch(/store credit/);
  });

  it("buys one label and sends one email when the same button is clicked twice", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
    const order = await makeOrder();
    const { shippo, buyLabel } = fakeShippo();
    const sendEmail = vi.fn(async (message: unknown) => void message);
    const input = { orderId: order.id, requestId: crypto.randomUUID() };

    await Promise.all([
      emailReturnLabel(input, "a@example.com", { db, shippo, sendEmail }),
      emailReturnLabel(input, "a@example.com", { db, shippo, sendEmail }),
    ]);
    await emailReturnLabel(input, "a@example.com", { db, shippo, sendEmail });

    expect(buyLabel).toHaveBeenCalledTimes(1);
    expect(await listReturnLabels(db, order.id)).toHaveLength(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("keeps the row when Shippo fails, buys nothing, and Try again finishes it", async () => {
    const order = await makeOrder();
    const { shippo, buyLabel } = fakeShippo({ failRates: 1 });
    const sendEmail = vi.fn(async (message: unknown) => void message);
    vi.spyOn(console, "error").mockImplementation(() => {});

    const first = await emailReturnLabel({ orderId: order.id, requestId: crypto.randomUUID() }, "a@example.com", { db, shippo, sendEmail });

    expect(first.ok).toBe(false);
    expect(buyLabel).not.toHaveBeenCalled();
    const [pending] = await listReturnLabels(db, order.id);
    expect(pending).toMatchObject({ shippoTransactionId: null, labelUrl: null, claimedAt: null });

    const second = await finishReturnLabel(pending.id, { db, shippo, sendEmail });
    expect(second).toMatchObject({ ok: true });
    expect(buyLabel).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("never buys twice when the label is still being created: the retry only looks it up", async () => {
    const order = await makeOrder();
    const slow = fakeShippo({ pending: true });
    const sendEmail = vi.fn(async (message: unknown) => void message);

    const first = await emailReturnLabel({ orderId: order.id, requestId: crypto.randomUUID() }, "a@example.com", { db, shippo: slow.shippo, sendEmail });
    expect(first).toMatchObject({ ok: false, error: expect.stringContaining("still creating") });
    expect(sendEmail).not.toHaveBeenCalled();
    const [pending] = await listReturnLabels(db, order.id);
    expect(pending.shippoTransactionId).toMatch(/^tx_/);

    const second = await finishReturnLabel(pending.id, { db, shippo: slow.shippo, sendEmail });
    expect(second).toMatchObject({ ok: true });
    expect(slow.buyLabel).toHaveBeenCalledTimes(1);
    expect(slow.getTransaction).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("saves no tracking link that is off the carrier allow-list, but still emails the label", async () => {
    const order = await makeOrder();
    const { shippo } = fakeShippo({ trackingUrl: "https://evil.example/track" });
    const sendEmail = vi.fn(async (message: unknown) => void message);

    const result = await emailReturnLabel({ orderId: order.id, requestId: crypto.randomUUID() }, "a@example.com", { db, shippo, sendEmail });

    expect(result).toMatchObject({ ok: true });
    const [label] = await listReturnLabels(db, order.id);
    expect(label).toMatchObject({ trackingUrl: null, labelUrl: "https://deliver.goshippo.com/label.pdf" });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("fails and does not save or email a label link that is not on a Shippo host", async () => {
    const order = await makeOrder();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { shippo, buyLabel } = fakeShippo({ labelUrl: "https://evil.example/label.pdf" });
    const sendEmail = vi.fn(async (message: unknown) => void message);

    const result = await emailReturnLabel({ orderId: order.id, requestId: crypto.randomUUID() }, "a@example.com", { db, shippo, sendEmail });

    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("not on a Shippo address") });
    const [label] = await listReturnLabels(db, order.id);
    expect(label).toMatchObject({ labelUrl: null, claimedAt: null, emailSentAt: null });
    expect(label.shippoTransactionId).toMatch(/^tx_/);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(buyLabel).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(logged.mock.calls[0][0]))).toMatchObject({ level: "error" });
    logged.mockRestore();
  });

  it("refuses an order that has not shipped or has no complete address", async () => {
    const { shippo, getRates } = fakeShippo();
    const sendEmail = vi.fn(async (message: unknown) => void message);
    const unshipped = await makeOrder({ fulfillment: "unfulfilled" });
    const noAddress = await makeOrder({ address: false });

    expect(await emailReturnLabel({ orderId: unshipped.id, requestId: crypto.randomUUID() }, "a@example.com", { db, shippo, sendEmail })).toMatchObject({
      ok: false, error: expect.stringContaining("once the order has shipped"),
    });
    expect(await emailReturnLabel({ orderId: noAddress.id, requestId: crypto.randomUUID() }, "a@example.com", { db, shippo, sendEmail })).toMatchObject({
      ok: false, error: expect.stringContaining("incomplete"),
    });
    expect(await emailReturnLabel({ orderId: 999_999_999, requestId: crypto.randomUUID() }, "a@example.com", { db, shippo, sendEmail })).toMatchObject({ ok: false });
    expect(getRates).not.toHaveBeenCalled();
    expect(await testDb.select().from(returnLabels).where(eq(returnLabels.orderId, unshipped.id))).toHaveLength(0);
  });

  it("keeps the label when the email fails, and Resend email sends it", async () => {
    const order = await makeOrder();
    const { shippo } = fakeShippo();
    const failing = vi.fn(async (message: unknown) => {
      void message;
      throw new Error("SES is down");
    });
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await emailReturnLabel({ orderId: order.id, requestId: crypto.randomUUID() }, "a@example.com", { db, shippo, sendEmail: failing });

    expect(result).toMatchObject({ ok: true, message: expect.stringContaining("could not be sent") });
    const [label] = await listReturnLabels(db, order.id);
    expect(label.emailSentAt).toBeNull();
    const ok = vi.fn(async (message: unknown) => void message);
    expect(await resendReturnLabelEmail(label.id, { db, sendEmail: ok })).toMatchObject({ ok: true });
    expect(ok).toHaveBeenCalledTimes(1);
    expect((await listReturnLabels(db, order.id))[0].emailSentAt).not.toBeNull();
  });
});
