import { afterAll, describe, expect, it, vi } from "vitest";
import { eq, like } from "drizzle-orm";
import { CONCURRENT_TEST_TIMEOUT_MS, createTestDb, databaseUrl, tag } from "@/lib/catalog/test-db";
import { orderItems, orders, packagePresets, type Db } from "@/lib/db";
import { FULFILLMENT_STATUSES, PAYMENT_STATUSES } from "@/lib/orders/status";
import { LABEL_UNCERTAIN_REASON_PREFIX, buyLabel, resendShippedEmail } from "./buy-label";
import { ShippoError, ShippoUnknownOutcomeError, createShippoClient, type ShippoClient, type ShippoPurchase } from "./shippo";
import type { ShippoRate } from "./rates";

const RATES: ShippoRate[] = [
  { id: "rate_priority", provider: "USPS", service: "Priority Mail", token: "usps_priority", amountCents: 900, estimatedDays: 2 },
  { id: "rate_ups", provider: "UPS", service: "Ground", amountCents: 600, estimatedDays: 4 },
  { id: "rate_ga", provider: "USPS", service: "Ground Advantage", token: "usps_ground_advantage", amountCents: 550, estimatedDays: 4 },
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

  async function makePreset() {
    const [preset] = await testDb
      .insert(packagePresets)
      .values({
        name: `${presetPrefix}-${++counter}`,
        lengthIn: 10,
        widthIn: 8,
        heightIn: 4,
        weightOz: 12.5,
      })
      .returning();
    return preset;
  }

  async function makeOrder(values: Partial<typeof orders.$inferInsert> = {}) {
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
      quantity: 2,
    });
    return order;
  }

  const reload = async (id: number) =>
    (await testDb.select().from(orders).where(eq(orders.id, id)))[0];

  type FakeOptions = {
    ratesError?: Error;
    rates?: ShippoRate[];
    purchase?: Partial<ShippoPurchase>;
    purchaseError?: Error;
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
      buyLabel: vi.fn(async (rateId: string, metadata: string) => {
        void rateId;
        void metadata;
        await new Promise((resolve) => setTimeout(resolve, options.delayMs ?? 0));
        if (options.purchaseError) throw options.purchaseError;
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
    expect(shippo.getRates.mock.calls[0][0].parcel).toEqual({
      length: 10,
      width: 8,
      height: 4,
      weightOz: 12.5,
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

  it("buys USPS Priority Mail for an express order, even though Ground Advantage is cheaper", async () => {
    const preset = await makePreset();
    const order = await makeOrder({ shippingService: "express" });
    const { shippo, deps } = setup();

    const result = await buyLabel(order.id, preset.id, deps);

    expect(result.ok).toBe(true);
    expect(shippo.buyLabel.mock.calls[0][0]).toBe("rate_priority");
    expect((await reload(order.id)).labelService).toBe("Priority Mail");
  });

  it("refuses an express order when Shippo has no Priority Mail rate, and buys nothing", async () => {
    const preset = await makePreset();
    const order = await makeOrder({ shippingService: "express" });
    const { shippo, deps } = setup({ rates: RATES.filter((rate) => rate.id !== "rate_priority") });

    const result = await buyLabel(order.id, preset.id, deps);

    expect(result).toMatchObject({ ok: false });
    expect(result.ok ? "" : result.error).toContain("no USPS Priority Mail rate");
    expect(shippo.buyLabel).not.toHaveBeenCalled();
    expect((await reload(order.id)).fulfillmentStatus).toBe("unfulfilled");
  });

  it("buys USPS Ground Advantage for a standard order", async () => {
    const preset = await makePreset();
    const order = await makeOrder();
    const { shippo, deps } = setup();

    expect((await buyLabel(order.id, preset.id, deps)).ok).toBe(true);
    expect(shippo.buyLabel.mock.calls[0][0]).toBe("rate_ga");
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

  it("flags the order and never buys again when Shippo does not answer the purchase", async () => {
    const preset = await makePreset();
    const order = await makeOrder();
    const silent = setup({ purchaseError: new ShippoUnknownOutcomeError("Could not reach Shippo.") });

    const result = await buyLabel(order.id, preset.id, silent.deps);

    expect(result.ok ? "" : result.error).toMatch(/Do not click Buy label again/);
    expect(await reload(order.id)).toMatchObject({
      fulfillmentStatus: "unfulfilled",
      shippoTransactionId: null,
      needsAttention: true,
    });
    expect((await reload(order.id)).attentionReason).toContain(LABEL_UNCERTAIN_REASON_PREFIX);

    // Even long after the claim would have timed out, a retry buys nothing until an admin resolves it.
    await testDb
      .update(orders)
      .set({ labelClaimedAt: new Date(Date.now() - 60 * 60 * 1000) })
      .where(eq(orders.id, order.id));
    const retry = setup();
    const blocked = await buyLabel(order.id, preset.id, retry.deps);
    expect(blocked.ok ? "" : blocked.error).toMatch(/Check Shippo first/);
    expect(retry.shippo.getRates).not.toHaveBeenCalled();
    expect(retry.shippo.buyLabel).not.toHaveBeenCalled();

    // Resolving the flag (what "Mark as resolved" does) lets the admin buy again.
    await testDb.update(orders).set({ needsAttention: false }).where(eq(orders.id, order.id));
    expect((await buyLabel(order.id, preset.id, retry.deps)).ok).toBe(true);
    expect(retry.shippo.buyLabel).toHaveBeenCalledTimes(1);
  });

  it("flags the order, not 'Nothing was charged', when Shippo's purchase reply cannot be read", async () => {
    const preset = await makePreset();
    const order = await makeOrder();
    const base = setup();
    const fetchFn = async (url: string | URL | Request) =>
      String(url).includes("/transactions/")
        ? new Response("<html", { status: 200 })
        : new Response(
            JSON.stringify({
              rates: [
                { object_id: "rate_ga", provider: "USPS", servicelevel: { name: "Ground Advantage", token: "usps_ground_advantage" }, amount: "5.50" },
              ],
            }),
            { status: 200 },
          );
    const shippo = createShippoClient("shippo_test_abc", fetchFn as unknown as typeof fetch);

    const result = await buyLabel(order.id, preset.id, { ...base.deps, shippo });

    const error = result.ok ? "" : result.error;
    expect(error).toMatch(/Do not click Buy label again/);
    expect(error).not.toContain("Nothing was charged");
    const saved = await reload(order.id);
    expect(saved.needsAttention).toBe(true);
    expect(saved.attentionReason).toContain(LABEL_UNCERTAIN_REASON_PREFIX);
  });

  it("releases the claim and shows a message when the rates reply cannot be read", async () => {
    const preset = await makePreset();
    const order = await makeOrder();
    const base = setup();
    const shippo = createShippoClient(
      "shippo_test_abc",
      (async () => new Response("<html", { status: 200 })) as unknown as typeof fetch,
    );

    const result = await buyLabel(order.id, preset.id, { ...base.deps, shippo });

    expect(result.ok ? "" : result.error).toMatch(/Nothing was saved/);
    expect(await reload(order.id)).toMatchObject({ labelClaimedAt: null });
  });

  it("keeps an earlier attention reason when it flags an uncertain purchase", async () => {
    const preset = await makePreset();
    const order = await makeOrder({ needsAttention: true, attentionReason: "Price check: mismatch." });
    const silent = setup({ purchaseError: new ShippoUnknownOutcomeError("Could not reach Shippo.") });

    await buyLabel(order.id, preset.id, silent.deps);

    const reason = (await reload(order.id)).attentionReason ?? "";
    expect(reason).toMatch(/^Price check: mismatch\. Label purchase uncertain/);
  });

  it("treats a plain Shippo refusal of the purchase as safe to retry", async () => {
    const preset = await makePreset();
    const order = await makeOrder();
    const refused = setup({ purchaseError: new ShippoError("Shippo returned an error (400).") });

    const result = await buyLabel(order.id, preset.id, refused.deps);

    expect(result.ok ? "" : result.error).toContain("Nothing was saved");
    expect(await reload(order.id)).toMatchObject({ needsAttention: false, labelClaimedAt: null });
  });

  it("saves no tracking link that is off the carrier allow-list, but still ships", async () => {
    const preset = await makePreset();
    const order = await makeOrder();
    const { deps } = setup({ purchase: { trackingUrl: "https://evil.example/track?n=1" } });

    expect((await buyLabel(order.id, preset.id, deps)).ok).toBe(true);

    expect(await reload(order.id)).toMatchObject({
      fulfillmentStatus: "shipped",
      trackingUrl: null,
      labelUrl: "https://deliver.goshippo.com/label.pdf",
    });
  });

  it("fails and does not save a label link that is not on a Shippo host, without buying twice", async () => {
    const preset = await makePreset();
    const order = await makeOrder();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const bad = setup({ purchase: { labelUrl: "https://evil.example/label.pdf" } });

    const result = await buyLabel(order.id, preset.id, bad.deps);

    expect(result.ok).toBe(false);
    expect(result.ok ? "" : result.error).toContain("Do not click Buy label again");
    expect(bad.sendEmail).not.toHaveBeenCalled();
    const saved = await reload(order.id);
    expect(saved).toMatchObject({ fulfillmentStatus: "unfulfilled", labelUrl: null, labelClaimedAt: null });
    expect(saved.shippoTransactionId).toMatch(/^tx_/);
    expect(logged).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(logged.mock.calls[0][0]))).toMatchObject({ level: "error" });

    // A retry re-reads the saved transaction and never buys a second label.
    const retry = setup();
    expect((await buyLabel(order.id, preset.id, retry.deps)).ok).toBe(true);
    expect(retry.shippo.buyLabel).not.toHaveBeenCalled();
    expect((await reload(order.id)).labelUrl).toBe("https://deliver.goshippo.com/label.pdf");
    logged.mockRestore();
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
    expect(first.shippo.getRates.mock.calls[0][0].parcel.weightOz).toBe(12.5);
    expect((await reload(withSaved.id)).packagePresetId).toBe(saved.id);

    const picked = await makeOrder();
    const second = setup();
    expect((await buyLabel(picked.id, other.id, second.deps)).ok).toBe(true);
    expect((await reload(picked.id)).packagePresetId).toBe(other.id);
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
