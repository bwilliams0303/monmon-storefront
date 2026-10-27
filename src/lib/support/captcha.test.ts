import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: () => ({}) }));

import { captchaConfig, verifyCaptcha } from "./captcha";

const on = { provider: "turnstile", siteKey: "site", secretKey: "secret" } as const;
const reply = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("captchaConfig", () => {
  it("is off by default and when only one key is set", () => {
    expect(captchaConfig({})).toEqual({ provider: "none" });
    expect(captchaConfig({ TURNSTILE_SITE_KEY: "site" })).toEqual({ provider: "none" });
    expect(captchaConfig({ TURNSTILE_SECRET_KEY: "secret" })).toEqual({ provider: "none" });
    expect(captchaConfig({ TURNSTILE_SITE_KEY: " ", TURNSTILE_SECRET_KEY: "secret" })).toEqual({ provider: "none" });
  });

  it("turns Turnstile on when both keys are set", () => {
    expect(captchaConfig({ TURNSTILE_SITE_KEY: "site", TURNSTILE_SECRET_KEY: "secret" })).toEqual(on);
  });
});

describe("verifyCaptcha", () => {
  it("passes without calling anyone when off", async () => {
    const fetchImpl = vi.fn();
    expect(await verifyCaptcha({ provider: "none" }, undefined, "1.2.3.4", fetchImpl)).toBe("passed");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("fails a missing token without calling Cloudflare", async () => {
    const fetchImpl = vi.fn();
    expect(await verifyCaptcha(on, null, "1.2.3.4", fetchImpl)).toBe("failed");
    expect(await verifyCaptcha(on, "", "1.2.3.4", fetchImpl)).toBe("failed");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("posts the secret, token and IP to siteverify and passes a success", async () => {
    const fetchImpl = reply({ success: true });
    expect(await verifyCaptcha(on, "tok", "203.0.113.9", fetchImpl)).toBe("passed");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    const body = init.body as URLSearchParams;
    expect(body.get("secret")).toBe("secret");
    expect(body.get("response")).toBe("tok");
    expect(body.get("remoteip")).toBe("203.0.113.9");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("fails an invalid token", async () => {
    expect(await verifyCaptcha(on, "tok", "local", reply({ success: false, "error-codes": ["invalid-input-response"] }))).toBe("failed");
  });

  it("fails open when Cloudflare is unreachable, times out or errors", async () => {
    expect(await verifyCaptcha(on, "tok", "1.2.3.4", vi.fn(async () => Promise.reject(new Error("offline"))))).toBe("unavailable");
    expect(await verifyCaptcha(on, "tok", "1.2.3.4", reply({}, 503))).toBe("unavailable");
    expect(await verifyCaptcha(on, "tok", "1.2.3.4", vi.fn(async () => new Response("not json")))).toBe("unavailable");
  });

  it("fails open when our own secret is wrong, so a misconfiguration can't lock everyone out", async () => {
    expect(await verifyCaptcha(on, "tok", "1.2.3.4", reply({ success: false, "error-codes": ["invalid-input-secret"] }))).toBe("unavailable");
  });
});
