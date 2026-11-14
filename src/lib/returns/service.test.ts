import { eq, inArray, like } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { CONCURRENT_TEST_TIMEOUT_MS, createTestDb, databaseUrl, products, tag, variants } from "@/lib/catalog/test-db";
import { discountCodes, orderItems, orders, returnItems, returns, type Db } from "@/lib/db";
import { parseReturnForm } from "./schemas";
import {
  finishReturn,
  listReturns,
  recordReturn,
  resendReturnEmail,
  type ReturnsStripe,
} from "./service";

describe("parseReturnForm", () => {
  const requestId = "0b0f3a2e-5d5c-4f64-9a38-5a8b6d1f2c11";
  const base = () => {
    const form = new FormData();
    form.set("orderId", "7");
    form.set("requestId", requestId);
    form.set("reason", "changed_mind");
    form.set("resolution", "store_credit");
    form.set("unworn", "on");
    form.set("qty_11", "2");
    form.set("qty_12", "0");
    form.set("qty_13", "");
    return form;
  };

  it("reads the items, ignoring zero and blank quantities", () => {
    const parsed = parseReturnForm(base());
    expect(parsed).toMatchObject({
      ok: true,
      data: {
        orderId: 7,
        reason: "changed_mind",
        resolution: "store_credit",
        restock: false,
        refundShipping: false,
        note: null,
        items: [{ orderItemId: 11, quantity: 2 }],
      },
    });
  });

  it("needs at least one item", () => {
    const form = base();
    form.set("qty_11", "0");
    expect(parseReturnForm(form)).toEqual({ ok: false, error: "Choose at least one item to return." });
  });

  it("needs the unworn box for a changed mind", () => {
    const form = base();
    form.delete("unworn");
    const parsed = parseReturnForm(form);
    expect(parsed.ok).toBe(false);
    expect(!parsed.ok && parsed.error).toMatch(/unworn, unwashed/);
  });

  it("only allows a card refund for our own mistakes", () => {
    const form = base();
    form.set("resolution", "card_refund");
    expect(parseReturnForm(form).ok).toBe(false);
    form.set("reason", "damaged");
    form.delete("unworn");
    form.set("refundShipping", "on");
    expect(parseReturnForm(form)).toMatchObject({ ok: true, data: { resolution: "card_refund", refundShipping: true } });
  });

  it("ignores the shipping option on store credit", () => {
    const form = base();
    form.set("refundShipping", "on");
    expect(parseReturnForm(form)).toMatchObject({ ok: true, data: { refundShipping: false } });
  });

  it.each([
    ["orderId", "abc"],
    ["orderId", "-3"],
    ["requestId", "not-a-uuid"],
    ["reason", "because"],
    ["resolution", "cash"],
    ["qty_11", "1.5"],
    ["qty_11", "-1"],
    ["qty_11", "lots"],
  ])("rejects %s = %s", (name, value) => {
    const form = base();
    form.set(name, value);
    expect(parseReturnForm(form).ok).toBe(false);
  });

  it("rejects a long note", () => {
    const form = base();
    form.set("note", "x".repeat(501));
    expect(parseReturnForm(form).ok).toBe(false);
  });
});

describe.skipIf(!databaseUrl)("returns (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const run = tag();
  const sessionPrefix = `cs_test_ret_${run}_`;
  const slugPrefix = `test-returns-${run}`;
  let counter = 0;
  const codeIds: number[] = [];

  afterAll(async () => {
    await testDb.delete(orders).where(like(orders.stripeCheckoutSessionId, `${sessionPrefix}%`));
    if (codeIds.length > 0) await testDb.delete(discountCodes).where(inArray(discountCodes.id, codeIds));
    await testDb.delete(products).where(like(products.slug, `${slugPrefix}%`));
    await pool.end();
  });

  /** A fake Stripe that numbers what it creates and can be told to fail refunds. */
  function fakeStripe() {
    const state = {
      failRefunds: 0,
      refunds: [] as { id: string; amount: number; metadata: Record<string, string> }[],
      couponsCreated: 0,
    };
    const refundsCreate = vi.fn(
      async (params: { amount: number; metadata: Record<string, string> }, options: { idempotencyKey: string }) => {
        void options;
        await new Promise((resolve) => setTimeout(resolve, 5));
        if (state.failRefunds > 0) {
          state.failRefunds--;
          throw Object.assign(new Error("Stripe is not reachable"), { type: "StripeConnectionError" });
        }
        const refund = { id: `re_${run}_${state.refunds.length + 1}`, amount: params.amount, metadata: params.metadata };
        state.refunds.push(refund);
        return refund;
      },
    );
    const stripe = {
      coupons: {
        create: vi.fn(async () => ({ id: `coupon_${run}_${++state.couponsCreated}` })),
        del: vi.fn(async (id: string) => ({ id, deleted: true })),
      },
      promotionCodes: {
        create: vi.fn(async () => ({ id: `promo_${run}_${++counter}` })),
        update: vi.fn(async () => ({})),
        list: vi.fn(async () => ({ data: [] })),
      },
      refunds: { create: refundsCreate, list: vi.fn(async () => ({ data: state.refunds })) },
    } as unknown as ReturnsStripe;
    return { stripe, state, refundsCreate };
  }

  function makeDeps(stripe: ReturnsStripe) {
    const sendEmail = vi.fn(async (message: unknown) => void message);
    return { deps: { db, stripe, sendEmail }, sendEmail };
  }

  /**
   * The worked example: A $40 x1, B $30 x2, $10 off, $8 shipping, $7.84 tax, $105.84 paid.
   * Each line has its own variant so stock can be checked.
   */
  async function makeOrder(
    options: { fulfillment?: "shipped" | "unfulfilled"; payment?: "paid" | "refunded"; intent?: boolean } = {},
  ) {
    const n = ++counter;
    const [product] = await testDb
      .insert(products)
      .values({ slug: `${slugPrefix}-${n}`, name: `Returns test ${n}`, status: "active" })
      .returning();
    const [va] = await testDb
      .insert(variants)
      .values({ productId: product.id, sku: `RET-${run}-${n}-A`, size: "M", color: "Black", priceCents: 4000, stock: 10 })
      .returning();
    const [vb] = await testDb
      .insert(variants)
      .values({ productId: product.id, sku: `RET-${run}-${n}-B`, size: "L", color: "Black", priceCents: 3000, stock: 10 })
      .returning();
    const [order] = await testDb
      .insert(orders)
      .values({
        stripeCheckoutSessionId: `${sessionPrefix}${n}`,
        stripePaymentIntentId: options.intent === false ? null : `pi_${run}_${n}`,
        email: "buyer@example.com",
        subtotalCents: 10000,
        discountCents: 1000,
        shippingCents: 800,
        taxCents: 784,
        totalCents: 10584,
        fulfillmentStatus: options.fulfillment ?? "shipped",
        paymentStatus: options.payment ?? "paid",
      })
      .returning();
    const [a, b] = await testDb
      .insert(orderItems)
      .values([
        { orderId: order.id, variantId: va.id, productName: "Tee A", variantLabel: "Black / M", sku: va.sku, unitPriceCents: 4000, quantity: 1 },
        { orderId: order.id, variantId: vb.id, productName: "Tee B", variantLabel: "Black / L", sku: vb.sku, unitPriceCents: 3000, quantity: 2 },
      ])
      .returning();
    return { order, a, b, va, vb };
  }

  const stockOf = async (variantId: number) =>
    (await testDb.select({ stock: variants.stock }).from(variants).where(eq(variants.id, variantId)))[0].stock;

  const form = (
    orderId: number,
    items: { orderItemId: number; quantity: number }[],
    overrides: Partial<Parameters<typeof recordReturn>[0]> = {},
  ): Parameters<typeof recordReturn>[0] => ({
    orderId,
    requestId: crypto.randomUUID(),
    reason: "changed_mind",
    resolution: "store_credit",
    unworn: true,
    restock: true,
    refundShipping: false,
    note: null,
    items,
    ...overrides,
  });

  async function trackCodes(orderId: number) {
    const rows = await testDb.select({ id: discountCodes.id }).from(discountCodes).where(eq(discountCodes.sourceOrderId, orderId));
    codeIds.push(...rows.map((r) => r.id));
    return rows;
  }

  it("gives store credit for the item, its discount share and its tax, emails the code, and restocks", async () => {
    const { order, b, vb } = await makeOrder();
    const { stripe } = fakeStripe();
    const { deps, sendEmail } = makeDeps(stripe);

    const result = await recordReturn(form(order.id, [{ orderItemId: b.id, quantity: 1 }]), "admin@example.com", deps);

    expect(result.ok).toBe(true);
    const [row] = await listReturns(db, order.id);
    expect(row).toMatchObject({
      resolution: "store_credit",
      itemCents: 3000,
      discountCents: 300,
      taxCents: 216,
      shippingCents: 0,
      totalCents: 2916,
      restocked: true,
      adminEmail: "admin@example.com",
    });
    expect(row.completedAt).not.toBeNull();
    expect(row.code).toMatch(/^CREDIT[A-Z2-9]{12}$/);
    expect(row.items).toEqual([expect.objectContaining({ orderItemId: b.id, quantity: 1, productName: "Tee B" })]);
    expect(await stockOf(vb.id)).toBe(11);

    const codes = await trackCodes(order.id);
    expect(codes).toHaveLength(1);
    const [code] = await testDb.select().from(discountCodes).where(eq(discountCodes.id, codes[0].id));
    expect(code).toMatchObject({ kind: "store_credit", amountOffCents: 2916, maxRedemptions: 1, expiresAt: null, active: true });

    expect(sendEmail).toHaveBeenCalledTimes(1);
    const message = sendEmail.mock.calls[0][0] as { to: string; subject: string; text: string };
    expect(message.to).toBe("buyer@example.com");
    expect(message.subject).toMatch(/store credit/);
    expect(message.text).toContain(row.code);
    expect(message.text).toContain("$29.16");
    expect(message.text).toContain("never expires");
    // Help goes through the contact form, never an address.
    expect(message.text).toContain("/contact?topic=returns&order=MM-");
    expect(message.text).not.toMatch(/mailto:/);
  });

  it("saves one row per returned line, with the right quantities", async () => {
    const { order, a, b, va } = await makeOrder();
    const [c] = await testDb
      .insert(orderItems)
      .values({ orderId: order.id, variantId: va.id, productName: "Tee C", variantLabel: "Black / M", sku: va.sku, unitPriceCents: 1000, quantity: 3 })
      .returning();
    const { stripe } = fakeStripe();
    const { deps } = makeDeps(stripe);

    const result = await recordReturn(
      form(order.id, [
        { orderItemId: a.id, quantity: 1 },
        { orderItemId: b.id, quantity: 2 },
        { orderItemId: c.id, quantity: 2 },
      ]),
      "admin@example.com",
      deps,
    );

    expect(result.ok).toBe(true);
    const saved = await testDb.select().from(returnItems).where(inArray(returnItems.orderItemId, [a.id, b.id, c.id]));
    expect(saved).toHaveLength(3);
    expect(Object.fromEntries(saved.map((row) => [row.orderItemId, row.quantity]))).toEqual({
      [a.id]: 1,
      [b.id]: 2,
      [c.id]: 2,
    });
    await trackCodes(order.id);
  });

  it("does not restock when asked not to", async () => {
    const { order, a, va } = await makeOrder();
    const { deps } = makeDeps(fakeStripe().stripe);
    const result = await recordReturn(form(order.id, [{ orderItemId: a.id, quantity: 1 }], { restock: false }), "admin@example.com", deps);
    expect(result.ok).toBe(true);
    expect(await stockOf(va.id)).toBe(10);
    expect((await listReturns(db, order.id))[0].restocked).toBe(false);
    await trackCodes(order.id);
  });

  it("makes one return, one code and one email when the same form is submitted twice at once", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
    const { order, b, vb } = await makeOrder();
    const { stripe, state } = fakeStripe();
    const { deps, sendEmail } = makeDeps(stripe);
    const input = form(order.id, [{ orderItemId: b.id, quantity: 1 }]);

    const results = await Promise.all([
      recordReturn(input, "admin@example.com", deps),
      recordReturn(input, "admin@example.com", deps),
    ]);

    expect(await listReturns(db, order.id)).toHaveLength(1);
    expect(state.couponsCreated).toBe(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(await stockOf(vb.id)).toBe(11);
    expect((await trackCodes(order.id))).toHaveLength(1);
    // One request did the work; the other either saw it finished or was told it is being finished.
    expect(results.some((r) => r.ok)).toBe(true);

    // Submitting it a third time later changes nothing.
    const again = await recordReturn(input, "admin@example.com", deps);
    expect(again.ok).toBe(true);
    expect(await listReturns(db, order.id)).toHaveLength(1);
    expect(state.couponsCreated).toBe(1);
  });

  it("never returns more than was bought, even with 5 submits at the same time", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
    const { order, b, vb } = await makeOrder(); // B was bought twice
    const { stripe } = fakeStripe();
    const { deps } = makeDeps(stripe);

    const results = await Promise.all(
      Array.from({ length: 5 }, () => recordReturn(form(order.id, [{ orderItemId: b.id, quantity: 1 }]), "admin@example.com", deps)),
    );

    expect(results.filter((r) => r.ok)).toHaveLength(2);
    const failures = results.filter((r) => !r.ok);
    expect(failures).toHaveLength(3);
    expect(failures.every((r) => !r.ok && /more of an item/.test(r.error))).toBe(true);
    const saved = await testDb.select().from(returnItems).where(eq(returnItems.orderItemId, b.id));
    expect(saved.reduce((sum, row) => sum + row.quantity, 0)).toBe(2);
    expect(await stockOf(vb.id)).toBe(12);
    await trackCodes(order.id);
  });

  it("is stopped by the database itself if the code were to ask for too many", async () => {
    const { order, b } = await makeOrder();
    const [first] = await testDb
      .insert(returns)
      .values({
        orderId: order.id, requestId: crypto.randomUUID(), adminEmail: "a@example.com", reason: "other",
        resolution: "store_credit", itemCents: 1, discountCents: 0, taxCents: 0, totalCents: 1, restock: false,
      })
      .returning();
    await testDb.insert(returnItems).values({ returnId: first.id, orderItemId: b.id, quantity: 2 });
    await expect(testDb.insert(returnItems).values({ returnId: first.id, orderItemId: b.id, quantity: 1 })).rejects.toThrow();

    const [second] = await testDb
      .insert(returns)
      .values({
        orderId: order.id, requestId: crypto.randomUUID(), adminEmail: "a@example.com", reason: "other",
        resolution: "store_credit", itemCents: 1, discountCents: 0, taxCents: 0, totalCents: 1, restock: false,
      })
      .returning();
    await expect(testDb.insert(returnItems).values({ returnId: second.id, orderItemId: b.id, quantity: 1 })).rejects.toMatchObject({
      cause: { message: expect.stringContaining("More units returned than bought") },
    });
  });

  it("is stopped by the database even when the lines come in one multi-row insert", async () => {
    const { order, b } = await makeOrder(); // B was bought twice
    const [ret] = await testDb
      .insert(returns)
      .values({
        orderId: order.id, requestId: crypto.randomUUID(), adminEmail: "a@example.com", reason: "other",
        resolution: "store_credit", itemCents: 1, discountCents: 0, taxCents: 0, totalCents: 1, restock: false,
      })
      .returning();
    await expect(
      testDb.insert(returnItems).values([
        { returnId: ret.id, orderItemId: b.id, quantity: 2 },
        { returnId: ret.id, orderItemId: b.id, quantity: 1 },
      ]),
    ).rejects.toThrow();
    expect(await testDb.select().from(returnItems).where(eq(returnItems.returnId, ret.id))).toHaveLength(0);
  });

  it("refunds part of the payment to the card with a key that is unique to the return", async () => {
    const { order, a, b, va } = await makeOrder();
    const { stripe, state, refundsCreate } = fakeStripe();
    const { deps, sendEmail } = makeDeps(stripe);

    const result = await recordReturn(
      form(order.id, [{ orderItemId: a.id, quantity: 1 }, { orderItemId: b.id, quantity: 2 }], {
        reason: "damaged", resolution: "card_refund", unworn: false, restock: false, refundShipping: true,
      }),
      "admin@example.com",
      deps,
    );

    expect(result.ok).toBe(true);
    const [row] = await listReturns(db, order.id);
    expect(row).toMatchObject({ resolution: "card_refund", shippingCents: 800, totalCents: 10584, stripeRefundId: state.refunds[0].id, discountCodeId: null });
    expect(refundsCreate).toHaveBeenCalledTimes(1);
    const [params, options] = refundsCreate.mock.calls[0];
    expect(params).toMatchObject({ payment_intent: expect.stringContaining(`pi_${run}_`), amount: 10584 });
    expect(options.idempotencyKey).toBe(`return-refund-${row.refundKey}`);
    expect(row.refundKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect((sendEmail.mock.calls[0][0] as { subject: string }).subject).toMatch(/refund is on its way/);
    expect(await stockOf(va.id)).toBe(10);
  });

  it("saves the return when Stripe fails, changes no stock, and a retry finishes it once", async () => {
    const { order, b, vb } = await makeOrder();
    const { stripe, state, refundsCreate } = fakeStripe();
    const { deps, sendEmail } = makeDeps(stripe);
    state.failRefunds = 1;
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    const first = await recordReturn(
      form(order.id, [{ orderItemId: b.id, quantity: 1 }], { reason: "wrong_item", resolution: "card_refund", unworn: false, restock: true }),
      "admin@example.com",
      deps,
    );

    expect(first.ok).toBe(false);
    expect(!first.ok && first.error).toMatch(/not finished/);
    expect(!first.ok && first.error).toMatch(/Stripe is not reachable/);
    const [pending] = await listReturns(db, order.id);
    expect(pending).toMatchObject({ completedAt: null, stripeRefundId: null, restocked: false, claimedAt: null });
    expect(await stockOf(vb.id)).toBe(10);
    expect(sendEmail).not.toHaveBeenCalled();
    // The items stay reserved: they cannot be returned a second time while this one is open.
    const blocked = await recordReturn(form(order.id, [{ orderItemId: b.id, quantity: 2 }]), "admin@example.com", deps);
    expect(blocked.ok).toBe(false);

    const second = await finishReturn(pending.id, deps);
    expect(second.ok).toBe(true);
    const [done] = await listReturns(db, order.id);
    expect(done.completedAt).not.toBeNull();
    expect(done.stripeRefundId).toBe(state.refunds[0].id);
    expect(state.refunds).toHaveLength(1);
    expect(refundsCreate).toHaveBeenCalledTimes(2); // the failed try and the retry
    expect(await stockOf(vb.id)).toBe(11);
    expect(sendEmail).toHaveBeenCalledTimes(1);

    // Finishing again does nothing.
    const third = await finishReturn(pending.id, deps);
    expect(third).toMatchObject({ ok: true, message: expect.stringContaining("already finished") });
    expect(await stockOf(vb.id)).toBe(11);
    expect(state.refunds).toHaveLength(1);
    logged.mockRestore();
  });

  it("finds a refund Stripe already made for this return instead of making a second", async () => {
    const { order, b } = await makeOrder();
    const { stripe, state, refundsCreate } = fakeStripe();
    const { deps } = makeDeps(stripe);
    state.failRefunds = 1;
    vi.spyOn(console, "error").mockImplementation(() => {});
    await recordReturn(
      form(order.id, [{ orderItemId: b.id, quantity: 1 }], { reason: "damaged", resolution: "card_refund", unworn: false }),
      "admin@example.com",
      deps,
    );
    const [pending] = await listReturns(db, order.id);
    // Stripe did make it (the first answer was lost), more than a day ago, so its key no longer protects us.
    state.refunds.push({ id: `re_${run}_lost`, amount: pending.totalCents, metadata: { returnKey: pending.refundKey } });

    await finishReturn(pending.id, deps);

    expect(refundsCreate).toHaveBeenCalledTimes(1);
    expect((await listReturns(db, order.id))[0].stripeRefundId).toBe(`re_${run}_lost`);
  });

  it("only lets two requests finish one return one at a time", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
    const { order, b } = await makeOrder();
    const { stripe, state } = fakeStripe();
    const { deps } = makeDeps(stripe);
    state.failRefunds = 1;
    vi.spyOn(console, "error").mockImplementation(() => {});
    await recordReturn(
      form(order.id, [{ orderItemId: b.id, quantity: 1 }], { reason: "damaged", resolution: "card_refund", unworn: false }),
      "admin@example.com",
      deps,
    );
    const [pending] = await listReturns(db, order.id);

    await Promise.all([finishReturn(pending.id, deps), finishReturn(pending.id, deps), finishReturn(pending.id, deps)]);

    expect(state.refunds).toHaveLength(1);
  });

  it("caps credits and refunds at what is left of the payment, and pays the shipping back only once", async () => {
    const { order, a, b } = await makeOrder();
    const { stripe, state } = fakeStripe();
    const { deps } = makeDeps(stripe);

    // First: A refunded with the shipping.
    const first = await recordReturn(
      form(order.id, [{ orderItemId: a.id, quantity: 1 }], { reason: "damaged", resolution: "card_refund", unworn: false, refundShipping: true }),
      "admin@example.com",
      deps,
    );
    expect(first.ok).toBe(true);
    // Second: B again asks for the shipping; it is not paid twice.
    const second = await recordReturn(
      form(order.id, [{ orderItemId: b.id, quantity: 2 }], { reason: "damaged", resolution: "card_refund", unworn: false, refundShipping: true }),
      "admin@example.com",
      deps,
    );
    expect(second.ok).toBe(true);

    const rows = await listReturns(db, order.id);
    expect(rows.map((r) => r.shippingCents).sort()).toEqual([0, 800]);
    expect(rows.reduce((sum, r) => sum + r.totalCents, 0)).toBe(10584);
    expect(state.refunds.reduce((sum, r) => sum + r.amount, 0)).toBe(10584);
  });

  it("refuses an order that has not shipped, is fully refunded, or has no card payment to refund", async () => {
    const { deps } = makeDeps(fakeStripe().stripe);
    const unshipped = await makeOrder({ fulfillment: "unfulfilled" });
    expect(await recordReturn(form(unshipped.order.id, [{ orderItemId: unshipped.a.id, quantity: 1 }]), "a@example.com", deps)).toMatchObject({
      ok: false, error: expect.stringContaining("after the order has shipped"),
    });

    const refunded = await makeOrder({ payment: "refunded" });
    expect(await recordReturn(form(refunded.order.id, [{ orderItemId: refunded.a.id, quantity: 1 }]), "a@example.com", deps)).toMatchObject({
      ok: false, error: expect.stringContaining("refunded in full"),
    });

    const noCard = await makeOrder({ intent: false });
    expect(
      await recordReturn(
        form(noCard.order.id, [{ orderItemId: noCard.a.id, quantity: 1 }], { reason: "damaged", resolution: "card_refund", unworn: false }),
        "a@example.com",
        deps,
      ),
    ).toMatchObject({ ok: false, error: expect.stringContaining("no card payment") });

    expect(await recordReturn(form(999_999_999, [{ orderItemId: 1, quantity: 1 }]), "a@example.com", deps)).toMatchObject({ ok: false });
    for (const o of [unshipped, refunded, noCard]) expect(await listReturns(db, o.order.id)).toHaveLength(0);
  });

  it("refuses an item that belongs to another order", async () => {
    const mine = await makeOrder();
    const other = await makeOrder();
    const { deps } = makeDeps(fakeStripe().stripe);
    const result = await recordReturn(form(mine.order.id, [{ orderItemId: other.a.id, quantity: 1 }]), "a@example.com", deps);
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("not part of this order") });
  });

  it("keeps the return when the email fails, and Resend email sends it", async () => {
    const { order, b } = await makeOrder();
    const { stripe } = fakeStripe();
    const sendEmail = vi.fn(async (message: unknown) => {
      void message;
      throw new Error("SES is down");
    });
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await recordReturn(form(order.id, [{ orderItemId: b.id, quantity: 1 }]), "a@example.com", { db, stripe, sendEmail });

    expect(result).toMatchObject({ ok: true, message: expect.stringContaining("could not be sent") });
    const [row] = await listReturns(db, order.id);
    expect(row.completedAt).not.toBeNull();
    expect(row.emailSentAt).toBeNull();

    const ok = vi.fn(async (message: unknown) => void message);
    const resent = await resendReturnEmail(row.id, { db, sendEmail: ok });
    expect(resent).toMatchObject({ ok: true });
    expect(ok).toHaveBeenCalledTimes(1);
    expect((await listReturns(db, order.id))[0].emailSentAt).not.toBeNull();
    await trackCodes(order.id);
  });

  it("does not send the email for a return that is not finished", async () => {
    const { order, b } = await makeOrder();
    const { stripe, state } = fakeStripe();
    const { deps, sendEmail } = makeDeps(stripe);
    state.failRefunds = 1;
    vi.spyOn(console, "error").mockImplementation(() => {});
    await recordReturn(form(order.id, [{ orderItemId: b.id, quantity: 1 }], { reason: "damaged", resolution: "card_refund", unworn: false }), "a@example.com", deps);
    const [pending] = await listReturns(db, order.id);
    expect(await resendReturnEmail(pending.id, deps)).toMatchObject({ ok: false });
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
