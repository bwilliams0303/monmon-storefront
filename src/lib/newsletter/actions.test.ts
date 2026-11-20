import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  subscribe: vi.fn(),
  consumeRateLimit: vi.fn(),
  headerValues: {} as Record<string, string>,
}));

vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/newsletter/service", () => ({ subscribe: mocks.subscribe }));
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: mocks.consumeRateLimit,
  waitText: (seconds: number) => `${Math.ceil(seconds / 60)} minutes`,
}));
vi.mock("@/lib/rate-limit/client-ip", () => ({ getClientIp: async () => "203.0.113.9" }));
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (name: string) => mocks.headerValues[name] ?? null }),
}));

import { IDLE } from "@/lib/forms/action-state";
import { joinListAction } from "./actions";

const { subscribe, consumeRateLimit, headerValues } = mocks;

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [k, v] of Object.entries(fields)) data.set(k, v);
  return data;
}
const idle = IDLE;

beforeEach(() => {
  subscribe.mockReset();
  consumeRateLimit.mockReset().mockResolvedValue({ allowed: true });
  for (const k of Object.keys(headerValues)) delete headerValues[k];
});

describe("joinListAction", () => {
  it("sends a normalised address to Klaviyo with the source Website footer", async () => {
    headerValues.referer = "https://example.test/shop/pajamas?utm=x#join";
    const result = await joinListAction(idle, form({ email: "  Mom@Example.COM " }));
    expect(result).toEqual({ status: "success", message: "" });
    expect(subscribe).toHaveBeenCalledWith(expect.anything(), "mom@example.com", "Website footer");
  });

  it("uses the source About page when the form was on /about", async () => {
    headerValues.referer = "https://example.test/about";
    await joinListAction(idle, form({ email: "a@example.com" }));
    expect(subscribe).toHaveBeenCalledWith(expect.anything(), "a@example.com", "About page");
  });

  it("falls back to Website footer when there is no usable referer", async () => {
    headerValues.referer = "not a url";
    await joinListAction(idle, form({ email: "a@example.com" }));
    expect(subscribe).toHaveBeenCalledWith(expect.anything(), "a@example.com", "Website footer");
  });

  it("rejects an invalid address without touching the limiter or database", async () => {
    const result = await joinListAction(idle, form({ email: "nope" }));
    expect(result).toEqual({ status: "error", message: "Enter an email address like name@example.com." });
    expect(consumeRateLimit).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
  });

  it("pretends success but sends nothing when the honeypot is filled", async () => {
    const result = await joinListAction(idle, form({ email: "bot@example.com", company: "Acme" }));
    expect(result).toEqual({ status: "success", message: "" });
    expect(consumeRateLimit).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
  });

  it("shows a plain wait message when rate limited", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 400 });
    const result = await joinListAction(idle, form({ email: "a@example.com" }));
    expect(result).toEqual({ status: "error", message: "Too many tries. Wait 7 minutes and try again." });
    expect(subscribe).not.toHaveBeenCalled();
  });

  it("shows a plain error, never the details or the address, when the database fails", async () => {
    subscribe.mockRejectedValue(new Error("boom"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await joinListAction(idle, form({ email: "a@example.com" }));
    expect(result.status).toBe("error");
    expect(JSON.stringify(result)).not.toContain("boom");
    expect(spy.mock.calls.flat().join(" ")).not.toContain("a@example.com");
    spy.mockRestore();
  });
});
