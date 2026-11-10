import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ requireAdmin: vi.fn(), reportError: vi.fn() }));
vi.mock("@/lib/auth/dal", () => ({ requireAdmin: mocks.requireAdmin }));
vi.mock("@/lib/monitoring", () => ({ reportError: mocks.reportError }));

import { sendTestServerErrorAction } from "./actions";

beforeEach(() => {
  mocks.requireAdmin.mockReset().mockResolvedValue(undefined);
  mocks.reportError.mockReset();
});

describe("sendTestServerErrorAction", () => {
  it("requires an admin before reporting anything", async () => {
    mocks.requireAdmin.mockRejectedValue(new Error("redirect"));
    await expect(sendTestServerErrorAction()).rejects.toThrow("redirect");
    expect(mocks.reportError).not.toHaveBeenCalled();
  });

  it("reports exactly one test error with a plain label and no ids", async () => {
    const state = await sendTestServerErrorAction();
    expect(mocks.reportError).toHaveBeenCalledTimes(1);
    const [error, context] = mocks.reportError.mock.calls[0];
    expect((error as Error).message).toBe("Monitoring test: server error (safe to ignore)");
    expect(context).toEqual({ label: "Monitoring test" });
    expect(state.status).toBe("success");
    expect(state.message).toContain("5 minutes");
  });
});
