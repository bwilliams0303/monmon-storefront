import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  reportError: vi.fn(),
  setVariantActive: vi.fn(),
}));
vi.mock("@/lib/auth/dal", () => ({ requireAdmin: () => mocks.requireAdmin() }));
vi.mock("@/lib/monitoring", () => ({ reportError: mocks.reportError }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/schema")>()),
  getDb: () => ({}),
}));
vi.mock("./variants", () => ({
  addVariant: vi.fn(),
  updateVariant: vi.fn(),
  setVariantActive: mocks.setVariantActive,
}));

import { setVariantActiveAction } from "./variant-actions";

const idle = { status: "idle", message: "" } as const;
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireAdmin.mockResolvedValue(undefined);
});

describe("setVariantActiveAction", () => {
  it("rejects a non-admin before reaching the service", async () => {
    mocks.requireAdmin.mockRejectedValue(new Error("NOT_FOUND"));
    await expect(setVariantActiveAction(idle, form({ variantId: "1", active: "true" }))).rejects.toThrow(
      "NOT_FOUND",
    );
    expect(mocks.setVariantActive).not.toHaveBeenCalled();
  });

  it("asks for a reload when the form is bad", async () => {
    const state = await setVariantActiveAction(idle, form({ variantId: "x", active: "true" }));
    expect(state).toEqual({ status: "error", message: "Something is off with this page. Please reload it." });
  });

  it("reports the error and returns the guard fallback when the service throws", async () => {
    const boom = new Error("boom");
    mocks.setVariantActive.mockRejectedValue(boom);
    const state = await setVariantActiveAction(idle, form({ variantId: "1", active: "true" }));
    expect(state).toEqual({
      status: "error",
      message: "Something went wrong on our side. Please try again in a moment.",
    });
    expect(mocks.reportError).toHaveBeenCalledTimes(1);
    expect(mocks.reportError).toHaveBeenCalledWith(boom, { label: "Admin action failed" });
  });
});
