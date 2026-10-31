import { afterEach, describe, expect, it, vi } from "vitest";

const completeLogin = vi.fn();
vi.mock("@/lib/auth/config", () => ({ authConfig: () => ({ adminEmails: [] }) }));
vi.mock("@/lib/auth/cookies", () => ({
  clearAuthTx: async () => {},
  readAuthTx: async () => ({ marker: "tx" }),
  writeAuthTx: async () => {},
  writeSessionCookies: async () => {},
}));
vi.mock("@/lib/auth/customer", () => ({ syncCustomerOnLogin: async () => ({ customer: { id: 1, email: "a@example.test" }, created: false }) }));
vi.mock("@/lib/auth/login", () => ({
  buildAuthorizeUrl: () => "https://cognito.example/authorize",
  completeLogin: (...args: unknown[]) => completeLogin(...args),
}));
vi.mock("@/lib/auth/sign-in-limit", () => ({ signInRateLimitResponse: async () => null }));
vi.mock("@/lib/auth/verifier", () => ({ idTokenVerifier: () => ({}) }));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/site", () => ({ siteUrl: () => "https://shop.example" }));
const addSignup = vi.fn(async () => {});
vi.mock("@/lib/newsletter/service", () => ({ addSignup: (...args: unknown[]) => addSignup(...(args as [])) }));
const ensureWelcomeOffer = vi.fn(async () => "skipped");
vi.mock("@/lib/welcome/offer", () => ({ ensureWelcomeOffer: (...args: unknown[]) => ensureWelcomeOffer(...(args as [])) }));
vi.mock("@/lib/stripe", () => ({ getStripe: () => ({}) }));
vi.mock("@/lib/email", () => ({ sendEmail: async () => {} }));
vi.mock("@/lib/env", () => ({ env: () => ({ PASSWORD_RESET_SECRET: "x".repeat(40) }) }));
// `after` only runs inside a real request; here the scheduled work is collected and run by the test.
const scheduled: Array<() => unknown> = [];
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (work: () => unknown) => void scheduled.push(work),
}));

import { NextRequest } from "next/server";
import { GET } from "./route";

afterEach(() => vi.restoreAllMocks());

const call = (query: string) => GET(new NextRequest(`https://shop.example/auth/callback?${query}`));

describe("GET /auth/callback", () => {
  it("logs a failed sign-in as one structured line without the code or state", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    completeLogin.mockResolvedValue({ kind: "error", reason: "state_mismatch" });

    const response = await call("code=secret-auth-code&state=secret-state");

    expect(response.headers.get("location")).toBe("https://shop.example/auth/error");
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0][0]);
    expect(line).not.toMatch(/secret/);
    expect(JSON.parse(line)).toEqual({ level: "warn", event: "sign_in_failed", reason: "state_mismatch" });
  });

  it("redirects a successful sign-in to the (already validated) return path", async () => {
    completeLogin.mockResolvedValue({ kind: "success", session: {}, tokens: {}, returnTo: "/account" });
    const response = await call("code=c&state=s");
    expect(response.headers.get("location")).toBe("https://shop.example/account");
  });

  it("starts the welcome offer after the redirect, for the customer this sign-in made", async () => {
    completeLogin.mockResolvedValue({ kind: "success", session: {}, tokens: {}, returnTo: "/account" });
    scheduled.length = 0;
    ensureWelcomeOffer.mockClear();
    await call("code=c&state=s");
    expect(ensureWelcomeOffer).not.toHaveBeenCalled(); // deferred: sign-in does not wait for it
    for (const work of scheduled) await work();
    expect(ensureWelcomeOffer).toHaveBeenCalledTimes(1);
  });

  it("falls back to the home page if a return path ever resolved off-site", async () => {
    completeLogin.mockResolvedValue({ kind: "success", session: {}, tokens: {}, returnTo: "//evil.example" });
    const response = await call("code=c&state=s");
    expect(response.headers.get("location")).toBe("https://shop.example/");
  });
});
