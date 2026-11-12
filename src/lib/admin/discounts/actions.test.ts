import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  reportError: vi.fn(),
  createDiscount: vi.fn(),
  deactivateDiscount: vi.fn(),
  reactivateDiscount: vi.fn(),
  turnOffOneTimeCode: vi.fn(),
  updateThankYouOffer: vi.fn(),
}));
vi.mock("@/lib/auth/dal", () => ({ requireAdmin: () => mocks.requireAdmin() }));
vi.mock("@/lib/monitoring", () => ({ reportError: mocks.reportError }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/stripe", () => ({ getStripe: () => ({}) }));
vi.mock("./service", () => ({
  createDiscount: mocks.createDiscount,
  deactivateDiscount: mocks.deactivateDiscount,
  reactivateDiscount: mocks.reactivateDiscount,
}));
vi.mock("./one-time", () => ({
  turnOffOneTimeCode: mocks.turnOffOneTimeCode,
  updateThankYouOffer: mocks.updateThankYouOffer,
}));

import { revalidatePath } from "next/cache";
import {
  createDiscountAction,
  deactivateDiscountAction,
  reactivateDiscountAction,
  turnOffOneTimeCodeAction,
  updateThankYouOfferAction,
} from "./actions";

const idle = { status: "idle", message: "" } as const;
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

const UNEXPECTED = "Something went wrong on our side. Nothing was changed. Please try again.";
const RELOAD = "Something is off with this page. Please reload it.";

const cases = [
  {
    name: "createDiscountAction",
    action: createDiscountAction,
    service: mocks.createDiscount,
    fields: { code: "SPRING10", kind: "percent", value: "10", expires: "", maxRedemptions: "" },
    label: "Creating a discount failed",
  },
  {
    name: "deactivateDiscountAction",
    action: deactivateDiscountAction,
    service: mocks.deactivateDiscount,
    fields: { discountId: "1" },
    label: "Deactivating a discount failed",
  },
  {
    name: "reactivateDiscountAction",
    action: reactivateDiscountAction,
    service: mocks.reactivateDiscount,
    fields: { discountId: "1" },
    label: "Switching a discount back on failed",
  },
  {
    name: "turnOffOneTimeCodeAction",
    action: turnOffOneTimeCodeAction,
    service: mocks.turnOffOneTimeCode,
    fields: { discountId: "1" },
    label: "Turning off a one-time code failed",
  },
  {
    name: "updateThankYouOfferAction",
    action: updateThankYouOfferAction,
    service: mocks.updateThankYouOffer,
    fields: { enabled: "on", kind: "percent", value: "10", validDays: "30" },
    label: "Saving the thank-you offer failed",
  },
] as const;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireAdmin.mockResolvedValue(undefined);
});

describe.each(cases)("$name", ({ action, service, fields, label }) => {
  it("rejects a non-admin before reaching the service", async () => {
    mocks.requireAdmin.mockRejectedValue(new Error("NOT_FOUND"));
    await expect(action(idle, form(fields))).rejects.toThrow("NOT_FOUND");
    expect(service).not.toHaveBeenCalled();
    expect(mocks.reportError).not.toHaveBeenCalled();
  });

  it("reports the error and returns the fallback when the service throws", async () => {
    const boom = new Error("boom");
    service.mockRejectedValue(boom);
    const state = await action(idle, form(fields));
    expect(state).toEqual({ status: "error", message: UNEXPECTED });
    expect(mocks.reportError).toHaveBeenCalledTimes(1);
    expect(mocks.reportError).toHaveBeenCalledWith(boom, { label });
  });
});

describe("discounts actions, other behaviour", () => {
  it.each([
    ["deactivateDiscountAction", deactivateDiscountAction, mocks.deactivateDiscount],
    ["reactivateDiscountAction", reactivateDiscountAction, mocks.reactivateDiscount],
    ["turnOffOneTimeCodeAction", turnOffOneTimeCodeAction, mocks.turnOffOneTimeCode],
  ] as const)("%s asks for a reload when the id is bad", async (_n, action, service) => {
    const state = await action(idle, form({ discountId: "x" }));
    expect(state).toEqual({ status: "error", message: RELOAD });
    expect(service).not.toHaveBeenCalled();
  });

  it("revalidates the discounts page on success", async () => {
    mocks.deactivateDiscount.mockResolvedValue({ status: "success", message: "ok" });
    await deactivateDiscountAction(idle, form({ discountId: "1" }));
    expect(revalidatePath).toHaveBeenCalledWith("/admin/discounts");
  });

  it("updateThankYouOfferAction revalidates even on an error state", async () => {
    mocks.updateThankYouOffer.mockResolvedValue({ status: "error", message: "nope" });
    const state = await updateThankYouOfferAction(
      idle,
      form({ enabled: "on", kind: "percent", value: "10", validDays: "30" }),
    );
    expect(state).toEqual({ status: "error", message: "nope" });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/discounts");
  });
});
