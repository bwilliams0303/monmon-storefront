import { beforeEach, describe, expect, it, vi } from "vitest";

const reportError = vi.hoisted(() => vi.fn());
vi.mock("@/lib/monitoring", () => ({ reportError }));

import { guard } from "./guard";

beforeEach(() => reportError.mockClear());

describe("guard", () => {
  it("returns what the body returns and reports nothing", async () => {
    const state = { status: "success", message: "ok" } as const;
    expect(await guard(async () => state, { label: "x" })).toBe(state);
    expect(reportError).not.toHaveBeenCalled();
  });

  it("reports the error under the label and returns the default message", async () => {
    const boom = new Error("boom");
    const state = await guard(
      async () => {
        throw boom;
      },
      { label: "Doing it failed" },
    );
    expect(state).toEqual({
      status: "error",
      message: "Something went wrong on our side. Please try again in a moment.",
    });
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledWith(boom, { label: "Doing it failed" });
  });

  it("uses the message it is given", async () => {
    const state = await guard(
      async () => {
        throw new Error("boom");
      },
      { label: "x", message: "Custom." },
    );
    expect(state).toEqual({ status: "error", message: "Custom." });
  });
});
