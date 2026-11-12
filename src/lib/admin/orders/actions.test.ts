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
const reportError = vi.fn();
vi.mock("@/lib/monitoring", () => ({ reportError: (...args: unknown[]) => reportError(...args) }));

import { revalidatePath } from "next/cache";
import { IDLE } from "@/lib/forms/action-state";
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
  setDefaultPackageAction,
  setFulfillmentStatusAction,
  setOrderPackageAction,
} from "./actions";

const initial = IDLE;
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
    setDefaultPackageAction: [setDefaultPackageAction, { packageId: "1" }],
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

  it("refuses an order id above the int4 range without touching the database", async () => {
    requireAdmin.mockResolvedValue({ email: "owner@example.com" });

    const buy = await buyLabelAction(initial, form({ orderId: "2147483648" }));
    const single = await buyLabelForOrderAction(2147483648);
    const status = await setFulfillmentStatusAction(
      initial,
      form({ orderId: "2147483648", to: "on_hold" }),
    );

    expect(buy).toEqual({ status: "error", message: "That order could not be found." });
    expect("error" in single && single.error).toBeTruthy();
    expect(status).toEqual({ status: "error", message: "That status could not be set." });
    expect(getDb).not.toHaveBeenCalled();
  });

  it("returns a friendly error for invalid input without touching the database", async () => {
    requireAdmin.mockResolvedValue({ email: "owner@example.com" });

    const buy = await buyLabelAction(initial, form({ orderId: "abc" }));
    const save = await savePackageAction(
      initial,
      form({ name: "", lengthIn: "1", widthIn: "1", heightIn: "1", weightOz: "1" }),
    );

    expect(buy).toEqual({ status: "error", message: "That order could not be found." });
    expect(save).toEqual({ status: "error", message: "Enter a name" });
    expect(getDb).not.toHaveBeenCalled();
  });

  describe("an unexpected failure (database down, missing configuration)", () => {
    const FRIENDLY = { status: "error", message: "Something went wrong on our side. Please try again in a moment." };

    it("becomes a reported, friendly message on the order forms instead of an error page", async () => {
      requireAdmin.mockResolvedValue({ email: "owner@example.com" });
      getShippo.mockImplementation(() => {
        throw new Error("SHIPPO_API_TOKEN is not set");
      });

      expect(await buyLabelAction(initial, form({ orderId: "1" }))).toEqual(FRIENDLY);
      expect(await resolveAttentionAction(initial, form({ orderId: "1" }))).toEqual(FRIENDLY);
      expect(await setDefaultPackageAction(initial, form({ packageId: "1" }))).toEqual(FRIENDLY);
      expect(reportError).toHaveBeenCalledTimes(3);
      expect(reportError).toHaveBeenCalledWith(expect.any(Error), { label: "Admin order action failed" });
    });
  });
});
