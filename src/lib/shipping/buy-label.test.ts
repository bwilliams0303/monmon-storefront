import { afterAll, describe, expect, it, vi } from "vitest";
import { eq, like } from "drizzle-orm";
import { CONCURRENT_TEST_TIMEOUT_MS, createTestDb, databaseUrl, tag } from "@/lib/catalog/test-db";
import { orderItems, orders, packagePresets, type Db } from "@/lib/db";
import { FULFILLMENT_STATUSES, PAYMENT_STATUSES } from "@/lib/orders/status";
import { buyLabel, resendShippedEmail } from "./buy-label";
import { ShippoError, type ShippoClient, type ShippoPurchase } from "./shippo";
import type { ShippoRate } from "./rates";

const RATES: ShippoRate[] = [
  { id: "rate_priority", provider: "USPS", service: "Priority Mail", amountCents: 900, estimatedDays: 2 },
  { id: "rate_ups", provider: "UPS", service: "Ground", amountCents: 600, estimatedDays: 4 },
  { id: "rate_ga", provider: "USPS", service: "Ground Advantage", amountCents: 550, estimatedDays: 4 },
];

// These tests commit real rows (concurrent claims cannot share a rolled-back
// transaction), so everything is tagged and deleted again in afterAll.
describe.skipIf(!databaseUrl)("buying shipping labels (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const run = tag();
  const sessionPrefix = `cs_test_label_${run}_`;
  const presetPrefix = `test-label-${run}`;
  let counter = 0;

  afterAll(async () => {
    await testDb.delete(orders).where(like(orders.stripeCheckoutSessionId, `${sessionPrefix}%`));
    await testDb.delete(packagePresets).where(like(packagePresets.name, `${presetPrefix}%`));
    await pool.end();
  });

  async function makePreset(values: Partial<typeof packagePresets.$inferInsert> = {}) {
    const [preset] = await testDb
      .insert(packagePresets)
      .values({
        name: `${presetPrefix}-${++counter}`,
        lengthIn: 10,
        widthIn: 8,
        heightIn: 4,
        weightOz: 12.5, // empty package weight
        ...values,
      })
      .returning();
    return preset;
  }

  // Smaller than any real package (0.125 in3), and the test items are smaller still (0.3 in per side),
  // so it is the recommended package for any normal test order even though other test files share this
  // table. The return label tests' tiny package is too narrow for these items, so it is never picked:
  // that file deletes it in its own afterAll, which would clear (on delete set null) the package saved
  // on our orders. Made once, removed in afterAll.
  let tinyMade = false;
  async function tinyPreset() {
    if (!tinyMade) {
      await makePreset({ lengthIn: 0.5, widthIn: 0.5, heightIn: 0.5, weightOz: 1 });
      tinyMade = true;
    }
  }

  /**
   * `item.weightOz` is one unit's weight (null = unknown); the order has `item.quantity` of them, each
   * folded `item.sideIn` on every side (null = size unknown).
   */
  async function makeOrder(
    values: Partial<typeof orders.$inferInsert> = {},
    item: { weightOz?: number | null; quantity?: number; sideIn?: number | null } = {},
  ) {
    const side = item.sideIn === undefined ? 0.3 : item.sideIn;
    const [order] = await testDb
      .insert(orders)
      .values({
        stripeCheckoutSessionId: `${sessionPrefix}${++counter}`,
        email: "buyer@example.com",
        subtotalCents: 5000,
        totalCents: 5800,
        shippingAddress: {
          name: "Test Buyer",
          line1: "123 Fake St",
          city: "Orem",
          state: "UT",
          postalCode: "84057",
          country: "US",
        },
        // Old enough that the customer's cancel window is over; labels can't be bought before that.
        createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000),
        ...values,
      })
      .returning();
    await testDb.insert(orderItems).values({
      orderId: order.id,
      productName: "Test Tee",
      variantLabel: "Black / M",
      sku: `LBL-${run}-${counter}`,
      unitPriceCents: 2500,
      quantity: item.quantity ?? 2,
      weightOz: item.weightOz === undefined ? 14 : item.weightOz,
      lengthIn: side,
      widthIn: side,
      heightIn: side,
    });
    return order;
  }

  const reload = async (id: number) =>
    (await testDb.select().from(orders).where(eq(orders.id, id)))[0];

  type FakeOptions = {
    ratesError?: Error;
    rates?: ShippoRate[];
    purchase?: Partial<ShippoPurchase>;
    delayMs?: number;
  };

  function setup(options: FakeOptions = {}) {
    const success = (id: string): ShippoPurchase => ({
      transactionId: id,
      status: "SUCCESS",
      trackingNumber: "9400100000000000000000",
      trackingUrl: "https://tools.usps.com/go/TrackConfirmAction?tLabels=9400100000000000000000",
      labelUrl: "https://deliver.goshippo.com/label.pdf",
      messages: [],
      rateId: "rate_ga",
      ...options.purchase,
    });
    const shippo = {
      getRates: vi.fn(async (input: Parameters<ShippoClient["getRates"]>[0]) => {
        void input;
        if (options.ratesError) throw options.ratesError;
        return options.rates ?? RATES;
      }),
      getRate: vi.fn(async () => RATES[2]),
      buyLabel: vi.fn(async () => {
        await new Promise((resolve) => setTimeout(resolve, options.delayMs ?? 0));
        return success(`tx_${run}_new${++counter}`);
      }),
      getTransaction: vi.fn(async (id: string) => success(id)),
    } satisfies ShippoClient;
    const sendEmail = vi.fn(async (message: unknown) => void message);
    return { shippo, sendEmail, deps: { db, shippo, sendEmail } };
  }

  it("buys the cheapest USPS label, saves everything and sends one email", async () => {
    const preset = await makePreset();
    const order = await makeOrder();
    const { shippo, sendEmail, deps } = setup();

    const result = await buyLabel(order.id, preset.id, deps);

    expect(result.ok).toBe(true);
    expect(shippo.getRates).toHaveBeenCalledTimes(1);
    // 2 tees x 14 oz + the 12.5 oz empty package + 1 oz = 41.5, rounded up to 42.
    expect(shippo.getRates.mock.calls[0][0].parcel).toEqual({
      length: 10,
      width: 8,
      height: 4,
      weightOz: 42,
    });
    expect(shippo.buyLabel).toHaveBeenCalledWith("rate_ga", `MM-${order.id}`);

    const saved = await reload(order.id);
    expect(saved.fulfillmentStatus).toBe("shipped");
    expect(saved.shippoTransactionId).toMatch(/^tx_/);
    expect(saved.labelCarrier).toBe("USPS");
    expect(saved.labelService).toBe("Ground Advantage");
    expect(saved.labelCostCents).toBe(550);
    expect(saved.trackingNumber).toBe("9400100000000000000000");
    expect(saved.trackingUrl).toContain("tools.usps.com");
    expect(saved.labelUrl).toBe("https://deliver.goshippo.com/label.pdf");
    expect(saved.shippedAt).toBeInstanceOf(Date);
    expect(saved.labelClaimedAt).toBeNull();
    expect(saved.shippedEmailSentAt).toBeInstanceOf(Date);

    expect(sendEmail).toHaveBeenCalledTimes(1);
    const email = sendEmail.mock.calls[0][0] as { to: string; text: string; subject: string };
    expect(email.to).toBe("buyer@example.com");
    expect(email.subject).toContain(`MM-${order.id}`);
    expect(email.text).toContain("tools.usps.com");
    expect(email.text).toContain("2 x Test Tee (Black / M)");
  });

  it("buys exactly one label when clicked several times at once", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
    const preset = await makePreset();
    const order = await makeOrder();
    const { shippo, sendEmail, deps } = setup({ delayMs: 80 });

    const results = await Promise.all([
      buyLabel(order.id, preset.id, deps),
      buyLabel(order.id, preset.id, deps),
      buyLabel(order.id, preset.id, deps),
    ]);

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(shippo.buyLabel).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect((await reload(order.id)).fulfillmentStatus).toBe("shipped");
  });

  it("refuses while another purchase holds the claim", async () => {
    const preset = await makePreset();
    const order = await makeOrder({ labelClaimedAt: new Date() });
    const { shippo, deps } = setup();

    const result = await buyLabel(order.id, preset.id, deps);

    expect(result).toMatchObject({ ok: false });
    expect(shippo.getRates).not.toHaveBeenCalled();
    expect((await reload(order.id)).fulfillmentStatus).toBe("unfulfilled");
  });

  it("never buys from a carrier other than USPS or UPS", async () => {
    const preset = await makePreset();
    const order = await makeOrder();
    const { shippo, deps } = setup({
      rates: [{ id: "rate_fedex", provider: "FedEx", service: "Ground", amountCents: 300, estimatedDays: 3 }],
    });

    const result = await buyLabel(order.id, preset.id, deps);

    expect(result).toMatchObject({ ok: false });
    expect(result.ok ? "" : result.error).toContain("no USPS or UPS rates");
    expect(shippo.buyLabel).not.toHaveBeenCalled();
    expect((await reload(order.id)).fulfillmentStatus).toBe("unfulfilled");
  });

  it("saves nothing when Shippo cannot return rates", async () => {
    const preset = await makePreset();
    const order = await makeOrder();
    const { shippo, sendEmail, deps } = setup({
      ratesError: new ShippoError("Shippo found no shipping rates for this package and address."),
    });

    const result = await buyLabel(order.id, preset.id, deps);

    expect(result).toMatchObject({ ok: false });
    expect(result.ok ? "" : result.error).toContain("no shipping rates");
    expect(shippo.buyLabel).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
    const saved = await reload(order.id);
    expect(saved).toMatchObject({
      fulfillmentStatus: "unfulfilled",
      shippoTransactionId: null,
      trackingNumber: null,
      labelUrl: null,
      labelClaimedAt: null,
      shippedAt: null,
    });
  });

  it("saves nothing when Shippo refuses the purchase, and a retry can run", async () => {
    const preset = await makePreset();
    const order = await makeOrder();
    const failing = setup({ purchase: { status: "ERROR", messages: ["Address not found."] } });

    const result = await buyLabel(order.id, preset.id, failing.deps);

    expect(result.ok ? "" : result.error).toContain("Address not found.");
    expect(await reload(order.id)).toMatchObject({
      fulfillmentStatus: "unfulfilled",
      shippoTransactionId: null,
      labelClaimedAt: null,
    });

    const working = setup();
    expect((await buyLabel(order.id, preset.id, working.deps)).ok).toBe(true);
  });

  it("keeps the transaction id when the email fails, and never buys again", async () => {
    const preset = await makePreset();
    const order = await makeOrder();
    const { shippo, sendEmail, deps } = setup();
    sendEmail.mockRejectedValueOnce(new Error("SES down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const first = await buyLabel(order.id, preset.id, deps);
    spy.mockRestore();

    expect(first.ok).toBe(true);
    expect(first.ok ? first.message : "").toContain("Resend shipped email");
    const afterFailure = await reload(order.id);
    expect(afterFailure.fulfillmentStatus).toBe("shipped");
    expect(afterFailure.shippoTransactionId).toMatch(/^tx_/);
    expect(afterFailure.shippedEmailSentAt).toBeNull();

    const retry = await buyLabel(order.id, preset.id, deps);
    expect(retry.ok).toBe(false);
    expect(shippo.buyLabel).toHaveBeenCalledTimes(1);

    const resent = await resendShippedEmail(order.id, deps);
    expect(resent.ok).toBe(true);
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect((await reload(order.id)).shippedEmailSentAt).toBeInstanceOf(Date);
  });

  it("finishes a half-done purchase from the saved transaction id without buying again", async () => {
    const preset = await makePreset();
    const order = await makeOrder({
      shippoTransactionId: `tx_${run}_existing`,
      labelCarrier: "USPS",
    });
    const { shippo, sendEmail, deps } = setup();

    const result = await buyLabel(order.id, preset.id, deps);

    expect(result.ok).toBe(true);
    expect(shippo.getTransaction).toHaveBeenCalledWith(`tx_${run}_existing`);
    expect(shippo.getRates).not.toHaveBeenCalled();
    expect(shippo.buyLabel).not.toHaveBeenCalled();
    const saved = await reload(order.id);
    expect(saved).toMatchObject({
      fulfillmentStatus: "shipped",
      shippoTransactionId: `tx_${run}_existing`,
      labelService: "Ground Advantage",
      labelCostCents: 550,
    });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("keeps a still-pending label's transaction id and finishes it on retry", async () => {
    const preset = await makePreset();
    const order = await makeOrder();
    const pending = setup({ purchase: { status: "PENDING", trackingNumber: null, labelUrl: null } });

    const first = await buyLabel(order.id, preset.id, pending.deps);

    expect(first.ok).toBe(false);
    const afterFirst = await reload(order.id);
    expect(afterFirst.fulfillmentStatus).toBe("unfulfilled");
    expect(afterFirst.shippoTransactionId).toMatch(/^tx_/);

    const retry = setup();
    const second = await buyLabel(order.id, preset.id, retry.deps);
    expect(second.ok).toBe(true);
    expect(retry.shippo.buyLabel).not.toHaveBeenCalled();
    expect((await reload(order.id)).fulfillmentStatus).toBe("shipped");
  });

  // Label eligibility matrix: only unfulfilled + (paid | partially_refunded) may buy.
  const combos = PAYMENT_STATUSES.flatMap((payment) =>
    FULFILLMENT_STATUSES.map((fulfillment) => [payment, fulfillment] as const),
  );
  it.each(combos)("payment %s + fulfillment %s", async (payment, fulfillment) => {
    const preset = await makePreset();
    const order = await makeOrder({ paymentStatus: payment, fulfillmentStatus: fulfillment });
    const { shippo, deps } = setup();
    const allowed = fulfillment === "unfulfilled" && payment !== "refunded";

    const result = await buyLabel(order.id, preset.id, deps);

    expect(result.ok).toBe(allowed);
    expect(shippo.buyLabel).toHaveBeenCalledTimes(allowed ? 1 : 0);
    const saved = await reload(order.id);
    expect(saved.paymentStatus).toBe(payment);
    expect(saved.fulfillmentStatus).toBe(allowed ? "shipped" : fulfillment);
  });

  it("tells the admin an on-hold order is on hold", async () => {
    const preset = await makePreset();
    const order = await makeOrder({ fulfillmentStatus: "on_hold" });
    const { deps } = setup();

    const result = await buyLabel(order.id, preset.id, deps);

    expect(result.ok ? "" : result.error).toContain("on hold");
  });

  it("uses the order's saved package when none is passed, and saves the one it used", async () => {
    const saved = await makePreset();
    const other = await makePreset();
    const withSaved = await makeOrder({ packagePresetId: saved.id });
    const first = setup();

    expect((await buyLabel(withSaved.id, null, first.deps)).ok).toBe(true);
    expect(first.shippo.getRates.mock.calls[0][0].parcel.weightOz).toBe(42);
    expect((await reload(withSaved.id)).packagePresetId).toBe(saved.id);

    const picked = await makeOrder();
    const second = setup();
    expect((await buyLabel(picked.id, other.id, second.deps)).ok).toBe(true);
    expect((await reload(picked.id)).packagePresetId).toBe(other.id);
  });

  describe("package and weight", () => {
    const parcelOf = (shippo: ReturnType<typeof setup>["shippo"]) => shippo.getRates.mock.calls[0][0].parcel;

    it("uses the recommended package and the calculated weight when nothing was chosen", async () => {
      await tinyPreset();
      const order = await makeOrder(); // 2 x 14 oz = 28 oz
      const { shippo, deps } = setup();

      expect((await buyLabel(order.id, null, deps)).ok).toBe(true);

      // The tiny package (0.5 x 0.5 x 0.5, 1 oz empty): 28 + 1 + 1 = 30 oz.
      expect(parcelOf(shippo)).toEqual({ length: 0.5, width: 0.5, height: 0.5, weightOz: 30 });
      // What was bought with is saved on the order.
      expect((await reload(order.id)).packagePresetId).not.toBeNull();
    });

    it("rounds the calculated weight up to a whole ounce", async () => {
      const preset = await makePreset({ weightOz: 2 });
      const order = await makeOrder({}, { weightOz: 6.25, quantity: 3 }); // 18.75 + 2 + 1 = 21.75
      const { shippo, deps } = setup();

      expect((await buyLabel(order.id, preset.id, deps)).ok).toBe(true);
      expect(parcelOf(shippo).weightOz).toBe(22);
    });

    it("a package chosen on the order beats the recommendation, and its own empty weight is used", async () => {
      await tinyPreset();
      const chosen = await makePreset({ weightOz: 20 });
      const order = await makeOrder({ packagePresetId: chosen.id });
      const { shippo, deps } = setup();

      expect((await buyLabel(order.id, null, deps)).ok).toBe(true);
      expect(parcelOf(shippo)).toEqual({ length: 10, width: 8, height: 4, weightOz: 49 }); // 28 + 20 + 1
    });

    it("a weight from a scale beats the calculated weight and is sent as typed", async () => {
      const preset = await makePreset();
      const order = await makeOrder({ actualWeightOz: 55.5 });
      const { shippo, deps } = setup();

      expect((await buyLabel(order.id, preset.id, deps)).ok).toBe(true);
      expect(parcelOf(shippo).weightOz).toBe(55.5);
    });

    it("refuses an order that fits no package, in plain words, without calling Shippo", async () => {
      await tinyPreset();
      const order = await makeOrder({}, { sideIn: 500 }); // longer than any package
      const { shippo, sendEmail, deps } = setup();

      const result = await buyLabel(order.id, null, deps);

      expect(result.ok).toBe(false);
      expect(result.ok ? "" : result.error).toMatch(/do not fit any package/);
      expect(shippo.getRates).not.toHaveBeenCalled();
      expect(shippo.buyLabel).not.toHaveBeenCalled();
      expect(sendEmail).not.toHaveBeenCalled();
      expect(await reload(order.id)).toMatchObject({ fulfillmentStatus: "unfulfilled", labelClaimedAt: null });
    });

    it("lets an admin ship a too-big order by choosing a package by hand", async () => {
      const preset = await makePreset();
      const order = await makeOrder({}, { sideIn: 500, weightOz: 5000, quantity: 1 });
      const { shippo, deps } = setup();

      expect((await buyLabel(order.id, preset.id, deps)).ok).toBe(true);
      expect(parcelOf(shippo).weightOz).toBe(5014); // 5000 + 12.5 + 1, rounded up
    });

    it("sends an order with a weight cap too low for the items to a bigger package", async () => {
      await tinyPreset();
      // 28 oz of items: a package capped at 1 oz is skipped even though it is smaller than anything else
      // (a cap this low also keeps it out of the way of other test files sharing the table).
      await makePreset({ lengthIn: 0.45, widthIn: 0.45, heightIn: 0.45, weightOz: 3, maxContentsOz: 1 });
      const order = await makeOrder();
      const { shippo, deps } = setup();

      expect((await buyLabel(order.id, null, deps)).ok).toBe(true);
      expect(parcelOf(shippo)).toEqual({ length: 0.5, width: 0.5, height: 0.5, weightOz: 30 });
    });

    it("refuses when an item has no weight and no scale weight was typed, without calling Shippo", async () => {
      const preset = await makePreset();
      const order = await makeOrder({}, { weightOz: null });
      const { shippo, deps } = setup();

      for (const packageId of [null, preset.id]) {
        const result = await buyLabel(order.id, packageId, deps);
        expect(result.ok).toBe(false);
        expect(result.ok ? "" : result.error).toContain("Test Tee (Black / M)");
      }
      expect(shippo.getRates).not.toHaveBeenCalled();
      expect(await reload(order.id)).toMatchObject({ fulfillmentStatus: "unfulfilled", labelClaimedAt: null });
    });

    it("ships an order with an unweighed item once a package is chosen and a scale weight typed", async () => {
      const preset = await makePreset();
      const order = await makeOrder({ packagePresetId: preset.id, actualWeightOz: 31 }, { weightOz: null });
      const { shippo, deps } = setup();

      expect((await buyLabel(order.id, null, deps)).ok).toBe(true);
      expect(parcelOf(shippo)).toEqual({ length: 10, width: 8, height: 4, weightOz: 31 });
    });

    it("still needs a package for an unweighed item, even with a scale weight", async () => {
      await tinyPreset();
      const order = await makeOrder({ actualWeightOz: 31 }, { weightOz: null });
      const { shippo, deps } = setup();

      const result = await buyLabel(order.id, null, deps);

      expect(result.ok).toBe(false);
      expect(shippo.getRates).not.toHaveBeenCalled();
    });

    it("does not look at the weights at all when finishing a label that was already bought", async () => {
      const preset = await makePreset();
      const order = await makeOrder({ shippoTransactionId: `tx_${run}_done` }, { weightOz: null });
      const { shippo, deps } = setup();

      expect((await buyLabel(order.id, preset.id, deps)).ok).toBe(true);
      expect(shippo.getRates).not.toHaveBeenCalled();
    });
  });

  it("will not buy a label for an incomplete address or a missing package", async () => {
    const preset = await makePreset();
    const noAddress = await makeOrder({ shippingAddress: { name: "Only A. Name" } });
    const fine = await makeOrder();
    const { shippo, deps } = setup();

    expect((await buyLabel(noAddress.id, preset.id, deps)).ok).toBe(false);
    expect((await buyLabel(fine.id, 0, deps)).ok).toBe(false);
    expect(shippo.getRates).not.toHaveBeenCalled();
    expect((await reload(noAddress.id)).labelClaimedAt).toBeNull();
    expect((await reload(fine.id)).labelClaimedAt).toBeNull();
  });
});
