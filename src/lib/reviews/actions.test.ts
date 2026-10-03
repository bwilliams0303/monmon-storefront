import { beforeEach, describe, expect, it, vi } from "vitest";

const getSession = vi.fn();
const getDb = vi.fn(() => {
  throw new Error("the database must not be touched");
});

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/dal", () => ({ getSession: () => getSession() }));
vi.mock("@/lib/auth/config", () => ({ authConfig: () => ({ adminEmails: [] }) }));
vi.mock("@/lib/db", () => ({ getDb: () => getDb() }));

import { IDLE } from "@/lib/admin/catalog/parse";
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
});
