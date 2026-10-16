import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  addSignup: vi.fn(),
  consumeRateLimit: vi.fn(),
  headerValues: {} as Record<string, string>,
}));

vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/newsletter/service", () => ({ addSignup: mocks.addSignup }));
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: mocks.consumeRateLimit,
  waitText: (seconds: number) => `${Math.ceil(seconds / 60)} minutes`,
}));
vi.mock("@/lib/rate-limit/client-ip", () => ({ getClientIp: async () => "203.0.113.9" }));
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (name: string) => mocks.headerValues[name] ?? null }),
}));

import { joinList } from "./actions";

const { addSignup, consumeRateLimit, headerValues } = mocks;

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [k, v] of Object.entries(fields)) data.set(k, v);
  return data;
}
const idle = { status: "idle" } as const;

beforeEach(() => {
  addSignup.mockReset();
  consumeRateLimit.mockReset().mockResolvedValue({ allowed: true });
  for (const k of Object.keys(headerValues)) delete headerValues[k];
});

describe("joinList", () => {
  it("stores a normalised address with the page path from the referer", async () => {
    headerValues.referer = "https://example.test/shop/pajamas?utm=x#join";
    const result = await joinList(idle, form({ email: "  Mom@Example.COM " }));
    expect(result).toEqual({ status: "joined" });
    expect(addSignup).toHaveBeenCalledWith(expect.anything(), { email: "mom@example.com", source: "/shop/pajamas" });
  });

  it("stores a null source when there is no usable referer", async () => {
    headerValues.referer = "not a url";
    await joinList(idle, form({ email: "a@example.com" }));
    expect(addSignup).toHaveBeenCalledWith(expect.anything(), { email: "a@example.com", source: null });
  });

  it("rejects an invalid address without touching the limiter or database", async () => {
    const result = await joinList(idle, form({ email: "nope" }));
    expect(result).toEqual({ status: "error", message: "Enter an email address like name@example.com." });
    expect(consumeRateLimit).not.toHaveBeenCalled();
    expect(addSignup).not.toHaveBeenCalled();
  });

  it("pretends success but stores nothing when the honeypot is filled", async () => {
    const result = await joinList(idle, form({ email: "bot@example.com", company: "Acme" }));
    expect(result).toEqual({ status: "joined" });
    expect(consumeRateLimit).not.toHaveBeenCalled();
    expect(addSignup).not.toHaveBeenCalled();
  });

  it("shows a plain wait message when rate limited", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 400 });
    const result = await joinList(idle, form({ email: "a@example.com" }));
    expect(result).toEqual({ status: "error", message: "Too many tries. Wait 7 minutes and try again." });
    expect(addSignup).not.toHaveBeenCalled();
  });

  it("shows a plain error, never the details or the address, when the database fails", async () => {
    addSignup.mockRejectedValue(new Error("boom"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await joinList(idle, form({ email: "a@example.com" }));
    expect(result.status).toBe("error");
    expect(JSON.stringify(result)).not.toContain("boom");
    expect(spy.mock.calls.flat().join(" ")).not.toContain("a@example.com");
    spy.mockRestore();
  });
});
