import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ requireAdmin: vi.fn(), unsubscribe: vi.fn(), reportError: vi.fn() }));
vi.mock("@/lib/monitoring", () => ({ reportError: mocks.reportError }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/dal", () => ({ requireAdmin: mocks.requireAdmin }));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/newsletter/service", () => ({ unsubscribe: mocks.unsubscribe }));

import { removeSubscriberAction } from "./actions";

const idle = { status: "idle", message: "" } as const;
function form(email: string) {
  const data = new FormData();
  data.set("email", email);
  return data;
}

beforeEach(() => {
  mocks.requireAdmin.mockReset().mockResolvedValue(undefined);
  mocks.unsubscribe.mockReset().mockResolvedValue("sent");
  mocks.reportError.mockReset();
});

describe("removeSubscriberAction", () => {
  it("requires an admin before doing anything", async () => {
    mocks.requireAdmin.mockRejectedValue(new Error("redirect"));
    await expect(removeSubscriberAction(idle, form("a@example.test"))).rejects.toThrow("redirect");
    expect(mocks.unsubscribe).not.toHaveBeenCalled();
  });

  it("unsubscribes the cleaned-up address in Klaviyo", async () => {
    const state = await removeSubscriberAction(idle, form("  Pat@Example.TEST "));
    expect(mocks.unsubscribe).toHaveBeenCalledWith(expect.anything(), "pat@example.test");
    expect(state.status).toBe("success");
  });

  it("says so when the removal was queued", async () => {
    mocks.unsubscribe.mockResolvedValue("queued");
    const state = await removeSubscriberAction(idle, form("a@example.test"));
    expect(state).toMatchObject({ status: "success" });
    expect(state.message).toContain("saved and will be sent automatically");
  });

  it("rejects a bad address without calling Klaviyo", async () => {
    const state = await removeSubscriberAction(idle, form("nope"));
    expect(state.status).toBe("error");
    expect(mocks.unsubscribe).not.toHaveBeenCalled();
  });

  it("shows a plain error when Klaviyo refuses it", async () => {
    mocks.unsubscribe.mockResolvedValue("rejected");
    expect((await removeSubscriberAction(idle, form("a@example.test"))).status).toBe("error");
  });

  it("reports the error and returns the fallback when the unsubscribe throws", async () => {
    const boom = new Error("boom");
    mocks.unsubscribe.mockRejectedValue(boom);
    const state = await removeSubscriberAction(idle, form("a@example.test"));
    expect(state).toEqual({
      status: "error",
      message: "Something went wrong on our side. Nothing was changed. Please try again.",
    });
    expect(mocks.reportError).toHaveBeenCalledTimes(1);
    expect(mocks.reportError).toHaveBeenCalledWith(boom, { label: "Removing a newsletter subscriber failed" });
  });
});
