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
  buyLabelAction,
  deletePackageAction,
  resendShippedEmailAction,
  resolveAttentionAction,
  savePackageAction,
  setDefaultPackageAction,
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

  it("returns a friendly error for invalid input without touching the database", async () => {
    requireAdmin.mockResolvedValue({ email: "owner@example.com" });

    const buy = await buyLabelAction(initial, form({ orderId: "abc" }));
    const save = await savePackageAction(
      initial,
      form({ name: "", lengthIn: "1", widthIn: "1", heightIn: "1", weightOz: "1" }),
    );

    expect(buy.error).toBeTruthy();
    expect(save.error).toBe("Enter a name");
    expect(getDb).not.toHaveBeenCalled();
  });
});
