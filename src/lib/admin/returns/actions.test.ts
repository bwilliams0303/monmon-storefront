import { beforeEach, describe, expect, it, vi } from "vitest";

// The returns actions turn service results into the shared form state. Everything they touch is mocked.
const requireAdmin = vi.fn();
vi.mock("@/lib/auth/dal", () => ({ requireAdmin: () => requireAdmin() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const getDb = vi.fn(() => ({}));
vi.mock("@/lib/db", () => ({ getDb: () => getDb() }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/shipping/shippo", () => ({ getShippo: () => ({}) }));
vi.mock("@/lib/stripe", () => ({ getStripe: () => ({}) }));
const reportError = vi.fn();
vi.mock("@/lib/monitoring", () => ({ reportError: (...args: unknown[]) => reportError(...args) }));

const finishReturn = vi.fn();
const resendReturnEmail = vi.fn();
vi.mock("@/lib/returns/service", () => ({
  recordReturn: vi.fn(),
  finishReturn: (...args: unknown[]) => finishReturn(...args),
  resendReturnEmail: (...args: unknown[]) => resendReturnEmail(...args),
}));
const finishReturnLabel = vi.fn();
vi.mock("@/lib/returns/label", () => ({
  emailReturnLabel: vi.fn(),
  finishReturnLabel: (...args: unknown[]) => finishReturnLabel(...args),
  resendReturnLabelEmail: vi.fn(),
}));

import { IDLE } from "@/lib/forms/action-state";
import {
  emailReturnLabelAction,
  finishReturnAction,
  finishReturnLabelAction,
  recordReturnAction,
  resendReturnEmailAction,
} from "./actions";

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

beforeEach(() => {
  vi.clearAllMocks();
  requireAdmin.mockResolvedValue({ email: "owner@example.com" });
});

describe("returns actions", () => {
  it("answers bad ids with the same messages as before, without calling a service", async () => {
    expect(await finishReturnAction(IDLE, form({ returnId: "abc" }))).toEqual({
      status: "error",
      message: "That return could not be found.",
    });
    expect(await finishReturnLabelAction(IDLE, form({ labelId: "2147483648" }))).toEqual({
      status: "error",
      message: "That label could not be found.",
    });
    expect(await emailReturnLabelAction(IDLE, form({ orderId: "1", requestId: "nope" }))).toEqual({
      status: "error",
      message: "That order could not be found.",
    });
    expect(await recordReturnAction(IDLE, form({ orderId: "1" }))).toMatchObject({ status: "error" });
    expect(finishReturn).not.toHaveBeenCalled();
    expect(finishReturnLabel).not.toHaveBeenCalled();
  });

  it("maps a service success to a success state and a failure to an error state", async () => {
    finishReturn.mockResolvedValue({ ok: true, message: "Return finished." });
    expect(await finishReturnAction(IDLE, form({ returnId: "7" }))).toEqual({
      status: "success",
      message: "Return finished.",
    });

    resendReturnEmail.mockResolvedValue({ ok: false, error: "The email could not be sent." });
    expect(await resendReturnEmailAction(IDLE, form({ returnId: "7" }))).toEqual({
      status: "error",
      message: "The email could not be sent.",
    });

    finishReturnLabel.mockResolvedValue({ ok: true, message: "Label emailed." });
    expect(await finishReturnLabelAction(IDLE, form({ labelId: "3" }))).toEqual({
      status: "success",
      message: "Label emailed.",
    });
    expect(finishReturnLabel).toHaveBeenCalledWith(3, expect.anything());
  });

  it("rejects a non-admin before doing anything", async () => {
    requireAdmin.mockRejectedValue(new Error("NOT_FOUND"));
    await expect(finishReturnAction(IDLE, form({ returnId: "7" }))).rejects.toThrow("NOT_FOUND");
    expect(getDb).not.toHaveBeenCalled();
    expect(finishReturn).not.toHaveBeenCalled();
  });

  it("turns an unexpected failure into a reported, friendly message instead of an error page", async () => {
    finishReturn.mockRejectedValue(new Error("connection terminated"));
    expect(await finishReturnAction(IDLE, form({ returnId: "7" }))).toEqual({
      status: "error",
      message: "Something went wrong on our side. Please try again in a moment.",
    });
    expect(reportError).toHaveBeenCalledWith(expect.any(Error), { label: "Admin returns action failed" });
  });
});
