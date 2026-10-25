import { afterEach, describe, expect, it, vi } from "vitest";

const completeLogin = vi.fn();
vi.mock("@/lib/auth/config", () => ({ authConfig: () => ({ adminEmails: [] }) }));
vi.mock("@/lib/auth/cookies", () => ({
  clearAuthTx: async () => {},
  readAuthTx: async () => ({ marker: "tx" }),
  writeAuthTx: async () => {},
  writeSessionCookies: async () => {},
}));
vi.mock("@/lib/auth/customer", () => ({ syncCustomerOnLogin: async () => {} }));
vi.mock("@/lib/auth/login", () => ({
  buildAuthorizeUrl: () => "https://cognito.example/authorize",
  completeLogin: (...args: unknown[]) => completeLogin(...args),
}));
vi.mock("@/lib/auth/sign-in-limit", () => ({ signInRateLimitResponse: async () => null }));
vi.mock("@/lib/auth/verifier", () => ({ idTokenVerifier: () => ({}) }));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/site", () => ({ siteUrl: () => "https://shop.example" }));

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

  it("falls back to the home page if a return path ever resolved off-site", async () => {
    completeLogin.mockResolvedValue({ kind: "success", session: {}, tokens: {}, returnTo: "//evil.example" });
    const response = await call("code=c&state=s");
    expect(response.headers.get("location")).toBe("https://shop.example/");
  });
});
