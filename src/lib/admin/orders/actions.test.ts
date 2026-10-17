import { beforeEach, describe, expect, it, vi } from "vitest";

// Everything the actions could touch is mocked so we can prove a non-admin reaches none of it.
const requireAdmin = vi.fn();
vi.mock("@/lib/auth/dal", () => ({ requireAdmin: () => requireAdmin() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const getDb = vi.fn(() => {
  throw new Error("db must not be touched");
});
vi.mock("@/lib/db", () => ({ getDb: () => getDb(), orders: {} }));
const getShippo = vi.fn();
vi.mock("@/lib/shipping/shippo", () => ({ getShippo: () => getShippo() }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn() }));

import { revalidatePath } from "next/cache";
import {
  bulkResolveAttentionAction,
  bulkSetFulfillmentAction,
  bulkSetPackageAction,
  buyLabelAction,
  buyLabelForOrderAction,
  deletePackageAction,
  resendShippedEmailAction,
  resolveAttentionAction,
  savePackageAction,
  setActualWeightAction,
  setFulfillmentStatusAction,
  setOrderPackageAction,
} from "./actions";

const initial = { error: null, message: null };
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

beforeEach(() => {
  vi.clearAllMocks();
  getDb.mockImplementation(() => {
    throw new Error("db must not be touched");
  });
});

describe("admin order actions", () => {
  const actions = {
    buyLabelAction: [buyLabelAction, { orderId: "1", packageId: "1" }],
    setOrderPackageAction: [setOrderPackageAction, { orderId: "1", packageId: "1" }],
    resendShippedEmailAction: [resendShippedEmailAction, { orderId: "1" }],
    resolveAttentionAction: [resolveAttentionAction, { orderId: "1" }],
    savePackageAction: [
      savePackageAction,
      { name: "Box", lengthIn: "1", widthIn: "1", heightIn: "1", weightOz: "1" },
    ],
    setActualWeightAction: [setActualWeightAction, { orderId: "1", weightOz: "20" }],
    deletePackageAction: [deletePackageAction, { packageId: "1" }],
  } as const;

  it.each(Object.entries(actions))("%s rejects a non-admin before doing anything", async (_name, [action, fields]) => {
    requireAdmin.mockRejectedValue(new Error("NOT_FOUND"));

    await expect(action(initial, form(fields))).rejects.toThrow("NOT_FOUND");

    expect(requireAdmin).toHaveBeenCalledTimes(1);
    expect(getDb).not.toHaveBeenCalled();
    expect(getShippo).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  describe("bulk actions", () => {
    const bulk = {
      bulkSetPackageAction: () => bulkSetPackageAction([1], 1),
      bulkSetFulfillmentAction: () => bulkSetFulfillmentAction([1], "on_hold"),
      bulkResolveAttentionAction: () => bulkResolveAttentionAction([1]),
      buyLabelForOrderAction: () => buyLabelForOrderAction(1),
      setFulfillmentStatusAction: () =>
        setFulfillmentStatusAction(initial, form({ orderId: "1", to: "on_hold" })),
    };

    it.each(Object.entries(bulk))("%s rejects a non-admin before doing anything", async (_name, call) => {
      requireAdmin.mockRejectedValue(new Error("NOT_FOUND"));

      await expect(call()).rejects.toThrow("NOT_FOUND");

      expect(requireAdmin).toHaveBeenCalledTimes(1);
      expect(getDb).not.toHaveBeenCalled();
      expect(getShippo).not.toHaveBeenCalled();
      expect(revalidatePath).not.toHaveBeenCalled();
    });

    it("rejects bad order ids without touching the database or Shippo", async () => {
      requireAdmin.mockResolvedValue({ email: "owner@example.com" });
      const tooMany = Array.from({ length: 101 }, (_, i) => i + 1);
      const junk = ["1"] as unknown as number[];

      const results = await Promise.all([
        bulkSetPackageAction([], null),
        bulkSetPackageAction(tooMany, null),
        bulkSetPackageAction(junk, null),
        bulkSetFulfillmentAction([], "on_hold"),
        bulkSetFulfillmentAction(tooMany, "on_hold"),
        bulkSetFulfillmentAction([1], "canceled" as unknown as "shipped"),
        bulkResolveAttentionAction(junk),
        buyLabelForOrderAction(Number.NaN),
        buyLabelForOrderAction("5" as unknown as number),
      ]);

      for (const result of results) {
        expect("error" in result && result.error).toBeTruthy();
      }
      expect(revalidatePath).not.toHaveBeenCalled();
      expect(getDb).not.toHaveBeenCalled();
      expect(getShippo).not.toHaveBeenCalled();
    });
  });

  it("returns a friendly error for invalid input without touching the database", async () => {
    requireAdmin.mockResolvedValue({ email: "owner@example.com" });

    const buy = await buyLabelAction(initial, form({ orderId: "abc" }));
    const save = await savePackageAction(
      initial,
      form({ name: "", lengthIn: "1", widthIn: "1", heightIn: "1", weightOz: "1" }),
    );

    const badHoldsUpTo = await savePackageAction(
      initial,
      form({ name: "Box", lengthIn: "1", widthIn: "1", heightIn: "1", weightOz: "1", maxContentsOz: "-4" }),
    );
    const badWeight = await setActualWeightAction(initial, form({ orderId: "1", weightOz: "heavy" }));
    const tooHeavy = await setActualWeightAction(initial, form({ orderId: "1", weightOz: "5000" }));
    const noOrder = await setActualWeightAction(initial, form({ orderId: "abc", weightOz: "5" }));

    expect(buy.error).toBeTruthy();
    expect(save.error).toBe("Enter a name");
    expect(badHoldsUpTo.error).toBe("Must be at least 0.1 oz");
    expect(badWeight.error).toBe("Enter a number");
    expect(tooHeavy.error).toBe("Must be 2400 oz (150 lb) or less");
    expect(noOrder.error).toBeTruthy();
    expect(getDb).not.toHaveBeenCalled();
  });
});
