import { eq, like } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { CONCURRENT_TEST_TIMEOUT_MS, createTestDb, databaseUrl, tag } from "@/lib/catalog/test-db";
import { orderItems, orders, packagePresets, returnLabels, type Db } from "@/lib/db";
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

  /** One unit's weight, and how many; `sideIn` is the folded size on every side (tiny by default). */
  type ItemSpec = { weightOz: number | null; quantity?: number; sideIn?: number };

  /** An order with one line of one 14 oz unit unless `items` says otherwise. */
  async function makeOrderWithItems(
    options: { fulfillment?: "shipped" | "unfulfilled"; address?: boolean; items?: ItemSpec[] } = {},
  ) {
    const n = ++counter;
    if (presetId === null) {
      // Smaller than any real package (0.0625 in3), and the test items are smaller still (0.2 in per side), so
      // it is the recommended package for any normal order even though other test files share this table.
      // Its 0.25 in sides are too short for the 0.3 in items of the label buying tests, so they never pick
      // it: a file whose orders saved this package would see it vanish when afterAll deletes it.
      const [preset] = await testDb
        .insert(packagePresets)
        .values({ name: `Return test tiny ${run}`, lengthIn: 1, widthIn: 0.25, heightIn: 0.25, weightOz: 1 })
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
        shippingAddress:
          options.address === false
            ? null
            : { name: "Pat Buyer", line1: "1 Test Lane", city: "Orem", state: "UT", postalCode: "84057", country: "US" },
      })
      .returning();
    const specs = options.items ?? [{ weightOz: 14 }];
    const items = await testDb
      .insert(orderItems)
      .values(
        specs.map((spec, index) => ({
          orderId: order.id,
          productName: `Return Tee ${index + 1}`,
          variantLabel: "Black / M",
          sku: `RL-${run}-${n}-${index}`,
          unitPriceCents: 1000,
          quantity: spec.quantity ?? 1,
          weightOz: spec.weightOz,
          lengthIn: spec.sideIn ?? 0.2,
          widthIn: spec.sideIn ?? 0.2,
          heightIn: spec.sideIn ?? 0.2,
        })),
      )
      .returning();
    return { order, items };
  }

  async function makeOrder(options: Parameters<typeof makeOrderWithItems>[0] = {}) {
    return (await makeOrderWithItems(options)).order;
  }

  function fakeShippo(options: { failRates?: number; pending?: boolean } = {}) {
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
        trackingUrl: options.pending ? null : "https://track.example/9201TRACK",
        labelUrl: options.pending ? null : "https://shippo.example/label.pdf",
        messages: [],
        rateId,
      };
    });
    const getTransaction = vi.fn(async (transactionId: string) => ({
      transactionId,
      status: "SUCCESS" as const,
      trackingNumber: "9201TRACK",
      trackingUrl: "https://track.example/9201TRACK",
      labelUrl: "https://shippo.example/label.pdf",
      messages: [],
      rateId: "rate_usps",
    }));
    return { shippo: { getRates, buyLabel, getTransaction, getRate: vi.fn() } as unknown as ShippoClient, getRates, buyLabel, getTransaction };
  }

  it("buys the cheapest USPS return label in the smallest package that holds the item and emails it", async () => {
    const order = await makeOrder();
    const { shippo, getRates, buyLabel } = fakeShippo();
    const sendEmail = vi.fn(async (message: unknown) => void message);

    const result = await emailReturnLabel({ orderId: order.id, requestId: crypto.randomUUID() }, "admin@example.com", { db, shippo, sendEmail });

    expect(result).toMatchObject({ ok: true });
    expect(getRates).toHaveBeenCalledTimes(1);
    expect(getRates.mock.calls[0][0]).toMatchObject({
      isReturn: true,
      to: { name: "Pat Buyer", street1: "1 Test Lane", zip: "84057" },
      // 14 oz tee + the 1 oz empty package + 1 oz = 16 oz.
      parcel: { length: 1, width: 0.25, height: 0.25, weightOz: 16 },
    });
    expect(buyLabel).toHaveBeenCalledWith("rate_usps", expect.any(String));
    const [label] = await listReturnLabels(db, order.id);
    expect(label).toMatchObject({
      carrier: "USPS",
      service: "Ground Advantage",
      costCents: 657,
      trackingNumber: "9201TRACK",
      labelUrl: "https://shippo.example/label.pdf",
      adminEmail: "admin@example.com",
      claimedAt: null,
    });
    expect(label.emailSentAt).not.toBeNull();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const message = sendEmail.mock.calls[0][0] as { to: string; subject: string; text: string };
    expect(message.to).toBe("buyer@example.com");
    expect(message.subject).toMatch(/prepaid return label/);
    expect(message.text).toContain("https://shippo.example/label.pdf");
    expect(message.text).toContain("9201TRACK");
    expect(message.text).not.toMatch(/reply to this email/i);
  });

  describe("package and weight from what is coming back", () => {
    const deliver = (sendEmail = vi.fn(async (message: unknown) => void message)) => ({ sendEmail });

    it("weighs only the items that are coming back", async () => {
      const { order, items } = await makeOrderWithItems({ items: [{ weightOz: 10 }, { weightOz: 30, quantity: 2 }] });
      const { shippo, getRates } = fakeShippo();

      const result = await emailReturnLabel(
        { orderId: order.id, requestId: crypto.randomUUID(), items: [{ orderItemId: items[1].id, quantity: 1 }] },
        "a@example.com",
        { db, shippo, ...deliver() },
      );

      expect(result).toMatchObject({ ok: true });
      expect(getRates.mock.calls[0][0]).toMatchObject({ parcel: { weightOz: 32 } }); // 30 + 1 + 1
    });

    it("weighs the whole order when no items are given", async () => {
      const { order } = await makeOrderWithItems({ items: [{ weightOz: 10 }, { weightOz: 30, quantity: 2 }] });
      const { shippo, getRates } = fakeShippo();

      await emailReturnLabel({ orderId: order.id, requestId: crypto.randomUUID() }, "a@example.com", { db, shippo, ...deliver() });

      expect(getRates.mock.calls[0][0]).toMatchObject({ parcel: { weightOz: 72 } }); // 10 + 60 + 1 + 1
    });

    it("ignores the package and scale weight chosen for the outbound parcel", async () => {
      const { order } = await makeOrderWithItems();
      await testDb.update(orders).set({ packagePresetId: presetId, actualWeightOz: 400 }).where(eq(orders.id, order.id));
      const { shippo, getRates } = fakeShippo();

      await emailReturnLabel({ orderId: order.id, requestId: crypto.randomUUID() }, "a@example.com", { db, shippo, ...deliver() });

      expect(getRates.mock.calls[0][0]).toMatchObject({ parcel: { weightOz: 16 } });
    });

    it("remembers what is coming back, so Try again after a Shippo failure weighs the same items", async () => {
      const { order, items } = await makeOrderWithItems({ items: [{ weightOz: 10 }, { weightOz: 30 }] });
      const { shippo, getRates } = fakeShippo({ failRates: 1 });
      vi.spyOn(console, "error").mockImplementation(() => {});

      await emailReturnLabel(
        { orderId: order.id, requestId: crypto.randomUUID(), items: [{ orderItemId: items[0].id, quantity: 1 }] },
        "a@example.com",
        { db, shippo, ...deliver() },
      );
      const [pending] = await listReturnLabels(db, order.id);
      expect(pending.contents).toEqual([{ orderItemId: items[0].id, quantity: 1 }]);

      expect(await finishReturnLabel(pending.id, { db, shippo, ...deliver() })).toMatchObject({ ok: true });
      expect(getRates).toHaveBeenCalledTimes(2);
      expect(getRates.mock.calls[1][0]).toMatchObject({ parcel: { weightOz: 12 } }); // 10 + 1 + 1
    });

    it("refuses items that fit no package, without saving a label or calling Shippo", async () => {
      const { order } = await makeOrderWithItems({ items: [{ weightOz: 20, sideIn: 500 }] });
      const { shippo, getRates, buyLabel } = fakeShippo();

      const result = await emailReturnLabel({ orderId: order.id, requestId: crypto.randomUUID() }, "a@example.com", { db, shippo, ...deliver() });

      expect(result).toMatchObject({ ok: false, error: expect.stringContaining("do not fit any package") });
      expect(getRates).not.toHaveBeenCalled();
      expect(buyLabel).not.toHaveBeenCalled();
      expect(await listReturnLabels(db, order.id)).toHaveLength(0);
    });

    it("refuses when a returned item has no weight, naming it, but not for items that stay behind", async () => {
      const { order, items } = await makeOrderWithItems({ items: [{ weightOz: null }, { weightOz: 12 }] });
      const { shippo, getRates } = fakeShippo();

      const blocked = await emailReturnLabel({ orderId: order.id, requestId: crypto.randomUUID() }, "a@example.com", { db, shippo, ...deliver() });
      expect(blocked).toMatchObject({ ok: false, error: expect.stringContaining("Return Tee 1 (Black / M)") });
      expect(getRates).not.toHaveBeenCalled();
      expect(await listReturnLabels(db, order.id)).toHaveLength(0);

      const fine = await emailReturnLabel(
        { orderId: order.id, requestId: crypto.randomUUID(), items: [{ orderItemId: items[1].id, quantity: 1 }] },
        "a@example.com",
        { db, shippo, ...deliver() },
      );
      expect(fine).toMatchObject({ ok: true });
      expect(getRates.mock.calls[0][0]).toMatchObject({ parcel: { weightOz: 14 } });
    });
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
