import { afterAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, databaseUrl, tag, type TestTx } from "@/lib/catalog/test-db";
import { orders, packagePresets, type Db } from "@/lib/db";
import { setFulfillmentStatus } from "@/lib/orders/fulfillment";
import { setOrderPackage } from "@/lib/orders/package";
import type { ShippoClient, ShippoPurchase } from "@/lib/shipping/shippo";
import { buyOneLabel, resolveAttention } from "./bulk";

const ADDRESS = {
  name: "Test Buyer",
  line1: "123 Fake St",
  city: "Orem",
  state: "UT",
  postalCode: "84057",
  country: "US",
};

// Every test runs in a transaction that is rolled back, so no data is left behind.
describe.skipIf(!databaseUrl)("bulk order operations (integration)", () => {
  const { pool, inRollback } = createTestDb();
  afterAll(() => pool.end());

  const seed = async (tx: TestTx, values: Partial<typeof orders.$inferInsert> = {}) => {
    const [order] = await tx
      .insert(orders)
      .values({
        stripeCheckoutSessionId: `cs_test_bulk_${tag()}`,
        email: "buyer@example.com",
        subtotalCents: 100,
        totalCents: 100,
        shippingAddress: ADDRESS,
        // Old enough that the customer's cancel window is over; labels can't be bought before that.
        createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000),
        ...values,
      })
      .returning();
    return order;
  };
  const preset = async (tx: TestTx) =>
    (
      await tx
        .insert(packagePresets)
        .values({ name: `test-bulk-${tag()}`, lengthIn: 10, widthIn: 8, heightIn: 4, weightOz: 12 })
        .returning()
    )[0];
  const reload = async (t: Db, id: number) =>
    (await t.select().from(orders).where(eq(orders.id, id)))[0];

  it("sets a package in bulk and reports the orders that cannot change", async () => {
    await inRollback(async (tx) => {
      const t = tx as unknown as Db;
      const box = await preset(tx);
      const open = await seed(tx);
      const hold = await seed(tx, { fulfillmentStatus: "on_hold" });
      const shipped = await seed(tx, { fulfillmentStatus: "shipped" });

      const results = await setOrderPackage(t, [open.id, hold.id, shipped.id, 999_999_999], box.id);

      expect(results.map((r) => [r.orderId, r.ok])).toEqual([
        [open.id, true],
        [hold.id, true],
        [shipped.id, false],
        [999_999_999, false],
      ]);
      expect((await reload(t, open.id)).packagePresetId).toBe(box.id);
      expect((await reload(t, hold.id)).packagePresetId).toBe(box.id);
      expect((await reload(t, shipped.id)).packagePresetId).toBeNull();

      // "Default" clears the saved package again.
      await setOrderPackage(t, [open.id], null);
      expect((await reload(t, open.id)).packagePresetId).toBeNull();
    });
  });

  it("changes statuses in bulk with a result per order", async () => {
    await inRollback(async (tx) => {
      const t = tx as unknown as Db;
      const a = await seed(tx);
      const b = await seed(tx);
      const shipped = await seed(tx, { fulfillmentStatus: "shipped" });

      const results = await setFulfillmentStatus(t, [a.id, b.id, shipped.id], "on_hold");

      expect(results.map((r) => r.ok)).toEqual([true, true, false]);
      expect(results[2]).toMatchObject({ ok: false, error: expect.stringContaining("shipped") });
      expect((await reload(t, a.id)).fulfillmentStatus).toBe("on_hold");
      expect((await reload(t, shipped.id)).fulfillmentStatus).toBe("shipped");
    });
  });

  it("marks attention resolved only on flagged orders", async () => {
    await inRollback(async (tx) => {
      const t = tx as unknown as Db;
      const flagged = await seed(tx, { needsAttention: true, attentionReason: "Oversold" });
      const clean = await seed(tx);

      const results = await resolveAttention(t, [flagged.id, clean.id, flagged.id, 999_999_999]);

      expect(results).toEqual([
        { orderId: flagged.id, ok: true },
        { orderId: clean.id, ok: false, error: "This order was not flagged." },
        { orderId: 999_999_999, ok: false, error: "That order could not be found." },
      ]);
      expect(await reload(t, flagged.id)).toMatchObject({
        needsAttention: false,
        attentionReason: "Oversold",
      });
    });
  });

  describe("buying one label", () => {
    const purchase = (id: string): ShippoPurchase => ({
      transactionId: id,
      status: "SUCCESS",
      trackingNumber: "9400100000000000000001",
      trackingUrl: "https://tools.usps.com/go/TrackConfirmAction?tLabels=9400100000000000000001",
      labelUrl: "https://deliver.goshippo.com/label.pdf",
      messages: [],
      rateId: "rate_ga",
    });
    const fakeDeps = (t: Db) => {
      const rate = { id: "rate_ga", provider: "USPS", service: "Ground Advantage", amountCents: 550, estimatedDays: 4 };
      const shippo = {
        getRates: vi.fn(async () => [rate]),
        getRate: vi.fn(async () => rate),
        buyLabel: vi.fn(async () => purchase(`tx_bulk_${tag()}`)),
        getTransaction: vi.fn(async (id: string) => purchase(id)),
      } satisfies ShippoClient;
      const sendEmail = vi.fn(async (message: unknown) => void message);
      return { shippo, sendEmail, deps: { db: t, shippo, sendEmail } };
    };

    it("buys the label with the package saved on the order and marks it shipped", async () => {
      await inRollback(async (tx) => {
        const t = tx as unknown as Db;
        const box = await preset(tx);
        const order = await seed(tx, { packagePresetId: box.id });
        const { shippo, sendEmail, deps } = fakeDeps(t);

        const result = await buyOneLabel(order.id, deps);

        expect(result.ok).toBe(true);
        expect(shippo.getRates.mock.calls[0]).toBeDefined();
        expect(shippo.buyLabel).toHaveBeenCalledTimes(1);
        expect(sendEmail).toHaveBeenCalledTimes(1);
        expect(await reload(t, order.id)).toMatchObject({
          fulfillmentStatus: "shipped",
          packagePresetId: box.id,
        });

        // A second attempt (a double click, a retried request) buys nothing more.
        const again = await buyOneLabel(order.id, deps);
        expect(again).toMatchObject({ ok: false, error: expect.stringContaining("already shipped") });
        expect(shippo.buyLabel).toHaveBeenCalledTimes(1);
        expect(sendEmail).toHaveBeenCalledTimes(1);
      });
    });

    it("says in the result whether the shipped email went out", async () => {
      await inRollback(async (tx) => {
        const t = tx as unknown as Db;
        await preset(tx);
        const sent = await seed(tx);
        const sentDeps = fakeDeps(t);
        const ok = await buyOneLabel(sent.id, sentDeps.deps);
        expect(ok).toMatchObject({ ok: true, message: expect.not.stringContaining("could not be sent") });
        expect(ok).toHaveProperty("emailSent", true);

        const unsent = await seed(tx);
        const failing = fakeDeps(t);
        failing.sendEmail.mockRejectedValueOnce(new Error("SES down"));
        const bad = await buyOneLabel(unsent.id, failing.deps);
        expect(bad).toMatchObject({ ok: true, message: expect.stringContaining("could not be sent") });
        expect(bad).toHaveProperty("emailSent", false);
      });
    });

    it.each([
      ["on hold", { fulfillmentStatus: "on_hold" as const }, "on hold"],
      ["shipped", { fulfillmentStatus: "shipped" as const }, "already shipped"],
      ["canceled", { fulfillmentStatus: "canceled" as const }, "canceled"],
      ["fully refunded", { paymentStatus: "refunded" as const }, "refunded"],
    ])("refuses an order that is %s without calling Shippo", async (_label, values, text) => {
      await inRollback(async (tx) => {
        const t = tx as unknown as Db;
        await preset(tx);
        const order = await seed(tx, values);
        const { shippo, sendEmail, deps } = fakeDeps(t);

        const result = await buyOneLabel(order.id, deps);

        expect(result).toMatchObject({ ok: false, error: expect.stringContaining(text) });
        expect(shippo.getRates).not.toHaveBeenCalled();
        expect(shippo.buyLabel).not.toHaveBeenCalled();
        expect(sendEmail).not.toHaveBeenCalled();
      });
    });

    it("gives a friendly error for an unknown order or a junk id", async () => {
      await inRollback(async (tx) => {
        const { shippo, deps } = fakeDeps(tx as unknown as Db);

        expect(await buyOneLabel(999_999_999, deps)).toEqual({
          ok: false,
          error: "That order could not be found.",
        });
        expect(await buyOneLabel("abc", deps)).toEqual({
          ok: false,
          error: "That order could not be found.",
        });
        expect(shippo.buyLabel).not.toHaveBeenCalled();
      });
    });
  });
});
