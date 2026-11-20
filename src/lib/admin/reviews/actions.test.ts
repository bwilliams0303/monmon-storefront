import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  reportError: vi.fn(),
  moderateReview: vi.fn(),
}));
vi.mock("@/lib/auth/dal", () => ({ requireAdmin: () => mocks.requireAdmin() }));
vi.mock("@/lib/monitoring", () => ({ reportError: mocks.reportError }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("./service", () => ({ moderateReview: mocks.moderateReview }));

import { moderateReviewAction } from "./actions";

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

describe("moderateReviewAction", () => {
  it("rejects a non-admin before reaching the service", async () => {
    mocks.requireAdmin.mockRejectedValue(new Error("NOT_FOUND"));
    await expect(moderateReviewAction(idle, form({ reviewId: "1", status: "approved" }))).rejects.toThrow(
      "NOT_FOUND",
    );
    expect(mocks.moderateReview).not.toHaveBeenCalled();
  });

  it("asks for a reload when the form is bad", async () => {
    const state = await moderateReviewAction(idle, form({ reviewId: "x", status: "approved" }));
    expect(state).toEqual({ status: "error", message: "Something is off with this page. Please reload it." });
    expect(mocks.moderateReview).not.toHaveBeenCalled();
  });

  it("reports the error and returns the fallback when the service throws", async () => {
    const boom = new Error("boom");
    mocks.moderateReview.mockRejectedValue(boom);
    const state = await moderateReviewAction(idle, form({ reviewId: "1", status: "approved" }));
    expect(state).toEqual({ status: "error", message: "Something went wrong on our side. Please try again." });
    expect(mocks.reportError).toHaveBeenCalledTimes(1);
    expect(mocks.reportError).toHaveBeenCalledWith(boom, { label: "Moderating a review failed" });
  });
});
