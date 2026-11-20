import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadSecrets } from "@/lib/secrets/load";
import { config, proxy } from "./proxy";

vi.mock("@/lib/secrets/load", () => ({ loadSecrets: vi.fn(async () => {}) }));

function request(path: string, cookie?: string, extraHeaders: Record<string, string> = {}) {
  return new NextRequest(`https://shop.example.com${path}`, {
    headers: { ...(cookie ? { cookie } : {}), ...extraHeaders },
  });
}

function location(response: Response) {
  return new URL(response.headers.get("location") ?? "http://none.invalid");
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://shop.example.com");
  vi.stubEnv("NODE_ENV", "production");
});
afterEach(() => vi.unstubAllEnvs());

describe("proxy (optimistic redirect only)", () => {
  it("sends a visitor with no cookies to sign in, remembering where they were going", async () => {
    const response = await proxy(request("/account/orders/5?x=1"));
    expect(response.status).toBe(307);
    const target = location(response);
    expect(target.origin).toBe("https://shop.example.com");
    expect(target.pathname).toBe("/auth/login");
    expect(target.searchParams.get("returnTo")).toBe("/account/orders/5?x=1");
    expect(target.searchParams.has("provider")).toBe(false);
  });

  it("sends admin visitors straight to Google sign-in", async () => {
    const target = location(await proxy(request("/admin")));
    expect(target.pathname).toBe("/auth/login");
    expect(target.searchParams.get("returnTo")).toBe("/admin");
    expect(target.searchParams.get("provider")).toBe("google");
  });

  it("refreshes first when only a refresh token is left", async () => {
    const target = location(await proxy(request("/account", "mm_refresh=abc")));
    expect(target.pathname).toBe("/auth/refresh");
    expect(target.searchParams.get("returnTo")).toBe("/account");
  });

  it("lets a request with an ID token cookie through (the page verifies it)", async () => {
    const response = await proxy(request("/account", "mm_id=whatever"));
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("ignores the dev override in production", async () => {
    vi.stubEnv("DEV_AUTH_USER", "dev@example.invalid");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
    const response = await proxy(request("/admin"));
    expect(response.status).toBe(307);
  });

  it("lets everything through under the dev override in development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("DEV_AUTH_USER", "dev@example.invalid");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await proxy(request("/admin"))).headers.get("x-middleware-next")).toBe("1");
  });
});

describe("proxy (origin lock)", () => {
  const secret = "a".repeat(64);

  beforeEach(() => vi.stubEnv("ORIGIN_VERIFY_SECRET", secret));

  it("waits for secrets before the origin lock", async () => {
    vi.stubEnv("APP_STAGE", "staging");
    vi.stubEnv("ORIGIN_VERIFY_SECRET", "");
    vi.mocked(loadSecrets).mockImplementationOnce(async () => {
      process.env.ORIGIN_VERIFY_SECRET = secret;
    });
    const response = await proxy(request("/", undefined, { "x-monmon-origin-verify": secret }));
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("proxy rejects when secrets cannot load", async () => {
    vi.mocked(loadSecrets).mockRejectedValueOnce(new Error("Could not load secrets from Parameter Store: x"));
    await expect(proxy(request("/"))).rejects.toThrow();
  });

  it("refuses a request without the header, with a bare 403 that is never cached", async () => {
    for (const path of ["/", "/products/tee", "/api/webhooks/stripe", "/account", "/admin"]) {
      const response = await proxy(request(path));
      expect(response.status, path).toBe(403);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.text()).toBe("");
    }
  });

  it("refuses a wrong or empty header, even with a session cookie", async () => {
    for (const value of ["wrong", "", secret.slice(1), `${secret}x`]) {
      const headers = { "x-monmon-origin-verify": value };
      expect((await proxy(request("/", undefined, headers))).status).toBe(403);
      expect((await proxy(request("/account", "mm_id=whatever", headers))).status).toBe(403);
    }
  });

  it("lets a request with the right header through to public pages and the webhook", async () => {
    const headers = { "x-monmon-origin-verify": secret };
    for (const path of ["/", "/products/tee", "/api/webhooks/stripe", "/auth/login"]) {
      expect((await proxy(request(path, undefined, headers))).headers.get("x-middleware-next"), path).toBe("1");
    }
  });

  it("still redirects account and admin visitors without a session, once the header is right", async () => {
    const headers = { "x-monmon-origin-verify": secret };
    expect(location(await proxy(request("/account", undefined, headers))).pathname).toBe("/auth/login");
    expect(location(await proxy(request("/admin/orders", undefined, headers))).pathname).toBe("/auth/login");
  });

  it("does not check the header when no secret is set (next dev, CI, e2e)", async () => {
    vi.stubEnv("ORIGIN_VERIFY_SECRET", "");
    expect((await proxy(request("/"))).headers.get("x-middleware-next")).toBe("1");
  });

  it("refuses everything on a deployed stage that lost its secret, rather than running unlocked", async () => {
    vi.stubEnv("ORIGIN_VERIFY_SECRET", "");
    vi.stubEnv("APP_STAGE", "production");
    expect((await proxy(request("/"))).status).toBe(403);
  });

  it("does not lock a laptop that sets APP_STAGE=development", async () => {
    vi.stubEnv("ORIGIN_VERIFY_SECRET", "");
    vi.stubEnv("APP_STAGE", "development");
    expect((await proxy(request("/"))).headers.get("x-middleware-next")).toBe("1");
  });
});

describe("proxy matcher", () => {
  // Same matching Next uses: the pattern is a path-to-regexp style regular expression, anchored.
  const pattern = new RegExp(`^${config.matcher[0]}$`);
  const matches = (path: string) => pattern.test(path);

  it("covers every page, route and server action", async () => {
    expect(config.matcher).toHaveLength(1);
    for (const path of [
      "/",
      "/account",
      "/account/orders/1",
      "/admin",
      "/admin/products",
      "/api/webhooks/stripe",
      "/auth/callback",
      "/products/tee",
      "/cart",
      "/email-images/12.jpg",
    ]) {
      expect(matches(path), path).toBe(true);
    }
  });

  it("skips only the build's static files and the image optimizer", async () => {
    for (const path of ["/_next/static/chunk.js", "/_next/image", "/favicon.ico"]) {
      expect(matches(path), path).toBe(false);
    }
  });
});
