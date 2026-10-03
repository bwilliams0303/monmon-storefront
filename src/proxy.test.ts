import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config, proxy } from "./proxy";

function request(path: string, cookie?: string) {
  return new NextRequest(`https://shop.example.com${path}`, {
    headers: cookie ? { cookie } : {},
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
  it("sends a visitor with no cookies to sign in, remembering where they were going", () => {
    const response = proxy(request("/account/orders/5?x=1"));
    expect(response.status).toBe(307);
    const target = location(response);
    expect(target.origin).toBe("https://shop.example.com");
    expect(target.pathname).toBe("/auth/login");
    expect(target.searchParams.get("returnTo")).toBe("/account/orders/5?x=1");
    expect(target.searchParams.has("provider")).toBe(false);
  });

  it("sends admin visitors straight to Google sign-in", () => {
    const target = location(proxy(request("/admin")));
    expect(target.pathname).toBe("/auth/login");
    expect(target.searchParams.get("returnTo")).toBe("/admin");
    expect(target.searchParams.get("provider")).toBe("google");
  });

  it("refreshes first when only a refresh token is left", () => {
    const target = location(proxy(request("/account", "mm_refresh=abc")));
    expect(target.pathname).toBe("/auth/refresh");
    expect(target.searchParams.get("returnTo")).toBe("/account");
  });

  it("lets a request with an ID token cookie through (the page verifies it)", () => {
    const response = proxy(request("/account", "mm_id=whatever"));
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("ignores the dev override in production", () => {
    vi.stubEnv("DEV_AUTH_USER", "dev@example.invalid");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
    const response = proxy(request("/admin"));
    expect(response.status).toBe(307);
  });

  it("lets everything through under the dev override in development", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("DEV_AUTH_USER", "dev@example.invalid");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(proxy(request("/admin")).headers.get("x-middleware-next")).toBe("1");
  });
});

describe("proxy matcher", () => {
  // Same matching Next uses: path-to-regexp style patterns.
  const matches = (path: string) =>
    config.matcher.some((pattern) => {
      const prefix = pattern.replace("/:path*", "");
      return path === prefix || path.startsWith(`${prefix}/`);
    });

  it("covers only account and admin pages", () => {
    expect(config.matcher).toEqual(["/account/:path*", "/admin/:path*"]);
    for (const path of ["/account", "/account/orders/1", "/admin", "/admin/products"]) {
      expect(matches(path), path).toBe(true);
    }
  });

  it("does not run on static assets, the Stripe webhook, auth routes or public pages", () => {
    for (const path of [
      "/_next/static/chunk.js",
      "/_next/image",
      "/api/webhooks/stripe",
      "/auth/callback",
      "/auth/login",
      "/products/tee",
      "/cart",
      "/favicon.ico",
      "/accounting",
    ]) {
      expect(matches(path), path).toBe(false);
    }
  });
});
