import { describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db";
import { startCheckout, type CheckoutStripe } from "./start";

// Two databases that share the Stripe sandbox (local dev and a test copy) can hand out the
// same hold ids. Stripe rejects a reused idempotency key with different parameters, so the
// key must not be built from hold ids alone.
vi.mock("./holds", () => ({
  reserveStock: vi.fn(async () => ({
    ok: true,
    holds: [{ id: 7 }, { id: 8 }],
    items: [
      {
        variantId: 1,
        productName: "Tee",
        variantLabel: "Black / M",
        unitPriceCents: 2500,
        quantity: 1,
        stripeTaxCode: "txcd_30011000",
      },
    ],
  })),
  stampHolds: vi.fn(async () => undefined),
  releaseHoldsByIds: vi.fn(async () => undefined),
  releaseHoldsBySession: vi.fn(async () => undefined),
}));

describe("startCheckout idempotency key", () => {
  it("differs between two attempts that got the same hold ids", async () => {
    const create = vi.fn(async (params: unknown, options: unknown) => {
      void params;
      void options;
      return { id: "cs_test_1", url: "https://checkout.stripe.test/pay/abc" };
    });
    const stripe = { checkout: { sessions: { create } } } as unknown as CheckoutStripe;
    const deps = { db: {} as Db, stripe, baseUrl: "https://shop.example.com", stage: "development" as const };

    await startCheckout([{ variantId: 1, quantity: 1 }], deps);
    await startCheckout([{ variantId: 1, quantity: 1 }], deps);

    const keys = create.mock.calls.map((call) => (call[1] as { idempotencyKey: string }).idempotencyKey);
    expect(keys).toHaveLength(2);
    expect(keys[0]).not.toBe(keys[1]);
    for (const key of keys) expect(key).toMatch(/^checkout-[0-9a-f-]{36}-holds-7-8$/);
  });
});
