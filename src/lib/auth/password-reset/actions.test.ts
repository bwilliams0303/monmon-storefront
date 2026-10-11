import { beforeEach, describe, expect, it, vi } from "vitest";

const consumeRateLimit = vi.fn();
const requestPasswordReset = vi.fn();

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
vi.mock("@/lib/rate-limit", () => ({ consumeRateLimit: (...args: unknown[]) => consumeRateLimit(...args) }));
vi.mock("./service", () => ({
  requestPasswordReset: (...args: unknown[]) => requestPasswordReset(...args),
  resetPassword: vi.fn(),
}));

import { PASSWORD_RESET_IP_LIMIT } from "@/lib/rate-limit/limits";
import { requestPasswordResetAction } from "./actions";
import { IDLE, REQUEST_SENT_MESSAGE } from "./state";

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
    expect(state).toEqual({ status: "sent", message: REQUEST_SENT_MESSAGE, email: "a@example.test" });
  });

  it("keeps the same generic response, and does no lookup or email, when limited", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 3000 });
    const state = await run("a@example.test");
    expect(requestPasswordReset).not.toHaveBeenCalled();
    expect(state).toEqual({ status: "sent", message: REQUEST_SENT_MESSAGE, email: "a@example.test" });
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
    expect(state.status).toBe("sent");
    expect(requestPasswordReset).not.toHaveBeenCalled();
  });
});
