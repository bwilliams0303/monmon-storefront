import { beforeEach, describe, expect, it, vi } from "vitest";

const consumeRateLimit = vi.fn();
const requestPasswordReset = vi.fn();
const resetPassword = vi.fn();

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@aws-sdk/client-cognito-identity-provider", () => ({ CognitoIdentityProviderClient: class {} }));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/env", () => ({
  env: () => ({
    AWS_REGION: "us-west-2",
    COGNITO_USER_POOL_ID: "pool",
    PASSWORD_RESET_SECRET: "x".repeat(32),
  }),
}));
vi.mock("@/lib/rate-limit/client-ip", () => ({ getClientIp: async () => "203.0.113.9" }));
vi.mock("@/lib/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
  consumeRateLimit: (...args: unknown[]) => consumeRateLimit(...args),
}));
vi.mock("./service", () => ({
  requestPasswordReset: (...args: unknown[]) => requestPasswordReset(...args),
  resetPassword: (...args: unknown[]) => resetPassword(...args),
}));

import { PASSWORD_RESET_IP_LIMIT, PASSWORD_RESET_SUBMIT_IP_LIMIT } from "@/lib/rate-limit/limits";
import { requestPasswordResetAction, resetPasswordAction } from "./actions";
import { CODE_LENGTH } from "./code";
import { PASSWORD_RULES } from "./schemas";
import { IDLE, INVALID_CODE_MESSAGE, REQUEST_SENT_MESSAGE, UNAVAILABLE_MESSAGE } from "./state";

function form(email: string) {
  const data = new FormData();
  data.set("email", email);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
});

async function run(email: string) {
  const pending = requestPasswordResetAction(IDLE, form(email));
  await vi.advanceTimersByTimeAsync(2000);
  return pending;
}

describe("requestPasswordResetAction per-IP limit", () => {
  it("counts attempts per client IP and proceeds while allowed", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: true });
    requestPasswordReset.mockResolvedValue(undefined);
    const state = await run("a@example.test");
    expect(consumeRateLimit).toHaveBeenCalledWith(
      expect.anything(),
      "password-reset:203.0.113.9",
      PASSWORD_RESET_IP_LIMIT,
    );
    expect(requestPasswordReset).toHaveBeenCalledTimes(1);
    expect(state).toEqual({ status: "success", message: REQUEST_SENT_MESSAGE, email: "a@example.test" });
  });

  it("keeps the same generic response, and does no lookup or email, when limited", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 3000 });
    const state = await run("a@example.test");
    expect(requestPasswordReset).not.toHaveBeenCalled();
    expect(state).toEqual({ status: "success", message: REQUEST_SENT_MESSAGE, email: "a@example.test" });
  });

  it("does not spend an attempt on an invalid email", async () => {
    const state = await run("not-an-email");
    expect(state.status).toBe("error");
    expect(consumeRateLimit).not.toHaveBeenCalled();
  });

  it("still answers generically if the limiter itself fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    consumeRateLimit.mockRejectedValue(new Error("db down"));
    const state = await run("a@example.test");
    expect(state.status).toBe("success");
    expect(requestPasswordReset).not.toHaveBeenCalled();
  });
});

function resetForm(fields: Partial<Record<"email" | "code" | "password" | "confirm", string>> = {}) {
  const data = new FormData();
  const values = { email: "a@example.test", code: "1".repeat(CODE_LENGTH), password: "Str0ng!Passw0rd", confirm: "Str0ng!Passw0rd", ...fields };
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

describe("resetPasswordAction per-IP limit", () => {
  it("counts attempts per client IP and checks the code while allowed", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: true });
    resetPassword.mockResolvedValue({ ok: false, reason: "invalid_code" });
    const state = await resetPasswordAction(IDLE, resetForm());
    expect(consumeRateLimit).toHaveBeenCalledWith(
      expect.anything(),
      "password-reset-submit:203.0.113.9",
      PASSWORD_RESET_SUBMIT_IP_LIMIT,
    );
    expect(resetPassword).toHaveBeenCalledTimes(1);
    expect(state).toEqual({ status: "error", message: INVALID_CODE_MESSAGE, email: "a@example.test" });
  });

  it("spends no code attempt and says to wait when limited", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 600 });
    const state = await resetPasswordAction(IDLE, resetForm());
    expect(resetPassword).not.toHaveBeenCalled();
    expect(state).toEqual({
      status: "error",
      message: "Too many attempts. Please try again in 10 minutes.",
      email: "a@example.test",
    });
  });

  it("does not spend an attempt on an invalid form", async () => {
    const state = await resetPasswordAction(IDLE, resetForm({ code: "" }));
    expect(state.status).toBe("error");
    expect(consumeRateLimit).not.toHaveBeenCalled();
  });
});

describe("result shapes the forms render", () => {
  it("forgot form: an invalid email comes back as a field error and echoes what was typed", async () => {
    const state = await run("not-an-email");
    expect(state.status).toBe("error");
    expect(state.fieldErrors?.email).toBeTruthy();
    expect(state.message).toBe("");
    expect(state.email).toBe("not-an-email");
  });

  it("reset form: a weak password comes back as the password rule on the password field", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: true });
    resetPassword.mockResolvedValue({ ok: false, reason: "password_policy" });
    const state = await resetPasswordAction(IDLE, resetForm());
    expect(state.status).toBe("error");
    expect(state.fieldErrors).toEqual({ password: PASSWORD_RULES });
    expect(state.message).toBe("");
    expect(state.email).toBe("a@example.test");
  });

  it("reset form: any other failure says the reset is unavailable", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: true });
    resetPassword.mockResolvedValue({ ok: false, reason: "unavailable" });
    const state = await resetPasswordAction(IDLE, resetForm());
    expect(state.status).toBe("error");
    expect(state.message).toBe(UNAVAILABLE_MESSAGE);
    expect(state.fieldErrors).toBeUndefined();
  });

  it("reset form: an invalid form comes back as field errors with no banner message", async () => {
    const state = await resetPasswordAction(IDLE, resetForm({ code: "" }));
    expect(state.fieldErrors?.code).toBeTruthy();
    expect(state.message).toBe("");
  });
});
