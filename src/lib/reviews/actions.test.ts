import { beforeEach, describe, expect, it, vi } from "vitest";

const getSession = vi.fn();
const getDb = vi.fn(() => {
  throw new Error("the database must not be touched");
});

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/dal", () => ({ getSession: () => getSession() }));
vi.mock("@/lib/auth/config", () => ({ authConfig: () => ({ adminEmails: [] }) }));
vi.mock("@/lib/db", () => ({ getDb: () => getDb() }));

const upsertCustomer = vi.fn();
vi.mock("@/lib/auth/request-customer", () => ({ upsertRequestCustomer: (...args: unknown[]) => upsertCustomer(...args) }));
const consumeRateLimit = vi.fn();
vi.mock("@/lib/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
  consumeRateLimit: (...args: unknown[]) => consumeRateLimit(...args),
}));
const submitReview = vi.fn();
vi.mock("./service", () => ({ submitReview: (...args: unknown[]) => submitReview(...args) }));

import { IDLE } from "@/lib/admin/catalog/parse";
import { REVIEW_SUBMIT_LIMIT } from "@/lib/rate-limit/limits";
import { submitReviewAction } from "./actions";

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

describe("submitReviewAction", () => {
  beforeEach(() => {
    getSession.mockReset();
    getDb.mockClear();
  });

  it("rejects a signed-out visitor before doing anything else", async () => {
    getSession.mockResolvedValue(null);
    const state = await submitReviewAction(
      IDLE,
      form({ productId: "1", rating: "5", title: "Hi", body: "A review body." }),
    );
    expect(state.status).toBe("error");
    expect(state.message).toMatch(/sign in/i);
    expect(getDb).not.toHaveBeenCalled();
  });

  describe("rate limit", () => {
    const fields = { productId: "1", rating: "5", title: "Hi", body: "A review body." };
    beforeEach(() => {
      getDb.mockReturnValue({} as never);
      getSession.mockResolvedValue({ email: "a@example.test" });
      upsertCustomer.mockResolvedValue({ id: 42 });
      submitReview.mockReset();
      consumeRateLimit.mockReset();
    });

    it("limits per customer and does not save when limited", async () => {
      consumeRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 1800 });
      const state = await submitReviewAction(IDLE, form(fields));
      expect(state.status).toBe("error");
      expect(state.message).toMatch(/try again in 30 minutes/);
      expect(consumeRateLimit).toHaveBeenCalledWith(expect.anything(), "review:42", REVIEW_SUBMIT_LIMIT);
      expect(submitReview).not.toHaveBeenCalled();
    });

    it("saves normally while under the limit", async () => {
      consumeRateLimit.mockResolvedValue({ allowed: true });
      submitReview.mockResolvedValue({ status: "success", productSlug: "tee", message: "Thanks!" });
      const state = await submitReviewAction(IDLE, form(fields));
      expect(state).toEqual({ status: "success", message: "Thanks!" });
      expect(submitReview).toHaveBeenCalledTimes(1);
    });
  });
});
