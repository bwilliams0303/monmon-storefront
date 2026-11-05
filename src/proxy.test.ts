import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PRELAUNCH_POLICY_PATHS } from "@/lib/prelaunch";
import { config, proxy } from "./proxy";

function request(path: string, cookie?: string, init: { method?: string; headers?: Record<string, string> } = {}) {
  return new NextRequest(`https://shop.example.com${path}`, {
    method: init.method,
    headers: { ...(cookie ? { cookie } : {}), ...init.headers },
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

describe("proxy outside prelaunch", () => {
  it("lets every page but /account and /admin straight through, with no session check", () => {
    for (const path of ["/", "/cart", "/products/tee", "/auth/login", "/accounting", "/administrator", "/api/webhooks/stripe"]) {
      const response = proxy(request(path));
      expect(response.headers.get("x-middleware-next"), path).toBe("1");
    }
  });

  it("does not refuse posts or server actions (PRELAUNCH unset or not exactly true)", () => {
    for (const value of [undefined, "", "false", "TRUE"]) {
      vi.stubEnv("PRELAUNCH", value ?? "");
      const post = proxy(request("/cart", undefined, { method: "POST", headers: { "next-action": "abc" } }));
      expect(post.headers.get("x-middleware-next"), String(value)).toBe("1");
    }
  });

  it("still protects /account and /admin sub-paths", () => {
    expect(proxy(request("/admin/products")).status).toBe(307);
    expect(proxy(request("/account/orders/1")).status).toBe(307);
  });
});

describe("proxy matcher", () => {
  // The same pattern Next uses, as an anchored regular expression.
  const matches = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path);

  it("covers every page and route", () => {
    expect(config.matcher).toHaveLength(1);
    for (const path of ["/", "/admin", "/account/orders/1", "/cart", "/api/join", "/api/webhooks/stripe", "/auth/login", "/brand/mon-mon-logo.png", "/icon.png", "/robots.txt", "/admin.rsc"]) {
      expect(matches(path), path).toBe(true);
    }
  });

  it("skips only Next's static files, the image optimizer and the favicon", () => {
    for (const path of ["/_next/static/chunk.js", "/_next/image", "/favicon.ico"]) {
      expect(matches(path), path).toBe(false);
    }
    expect(matches("/faviconxico")).toBe(true);
  });
});

describe("prelaunch lockdown (PRELAUNCH=true)", () => {
  beforeEach(() => vi.stubEnv("PRELAUNCH", "true"));

  const get = (path: string, headers?: Record<string, string>) => proxy(request(path, undefined, { headers }));
  const passes = (response: Response) => response.headers.get("x-middleware-next") === "1";

  function expectRedirectHome(response: Response, label: string) {
    expect(response.status, label).toBe(307);
    expect(location(response).href, label).toBe("https://shop.example.com/");
    expect(response.headers.get("cache-control"), label).toBe("no-store");
  }

  it("lets the allow list through for GET and HEAD", () => {
    const allowed = [
      "/",
      "/?utm_source=ad",
      ...PRELAUNCH_POLICY_PATHS,
      "/robots.txt",
      "/sitemap.xml",
      "/icon.png",
      "/favicon.ico",
      "/brand/mon-mon-logo.png",
      "/brand/lemon-mark.png",
    ];
    for (const path of allowed) {
      expect(passes(get(path)), path).toBe(true);
      expect(passes(proxy(request(path, undefined, { method: "HEAD" }))), `HEAD ${path}`).toBe(true);
    }
  });

  it("sends every other page home with a temporary, uncached redirect", () => {
    const blocked = [
      "/admin",
      "/admin/orders",
      "/account",
      "/account/orders/5",
      "/auth/login",
      "/auth/callback",
      "/cart",
      "/checkout/success",
      "/collections/all",
      "/products/x",
      "/about",
      "/contact",
      "/search",
      "/orders/x",
      "/admin.rsc",
      "/policies",
      "/policies/cookies",
      "/policies/privacy/extra",
      "/policies/privacy.rsc",
      "/policies/%2e%2e/admin",
      "/policies/..%2fadmin",
      "/policies/%2e%2e%2fadmin",
      "/policies/..\\admin",
      "/brand",
      "/brand/",
      "/brand/README.md",
      "/brand/..%2fadmin",
      "/brand/%2e%2e/admin",
      "/brand/a/b.png",
      "/api/join",
      "/api/webhooks/stripe",
      "/api/anything",
      "/email-images/x",
      "/_next/data/build/admin.json",
      "/__nextjs_original-stack-frames",
      "//admin",
      "/ROBOTS.TXT",
    ];
    for (const path of blocked) expectRedirectHome(get(path), path);
  });

  it("covers RSC requests and prefetches", () => {
    expectRedirectHome(get("/admin", { RSC: "1" }), "RSC /admin");
    expectRedirectHome(get("/cart?_rsc=abc", { RSC: "1", "Next-Router-Prefetch": "1" }), "prefetch /cart");
    expect(passes(get("/", { RSC: "1" }))).toBe(true);
  });

  it("ignores the session cookies and the dev sign-in override", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("DEV_AUTH_USER", "dev@example.invalid");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
    const target = proxy(
      new NextRequest("http://localhost:3000/admin", { headers: { cookie: "mm_id=abc; mm_refresh=def" } }),
    );
    expect(target.status).toBe(307);
    expect(location(target).pathname).toBe("/");
  });

  it("refuses any request with a next-action header, on any path and any method", () => {
    for (const path of ["/", "/cart", "/admin", "/account", "/policies/privacy", "/api/join", "/api/webhooks/stripe", "/nope"]) {
      for (const method of ["POST", "GET", "PUT"]) {
        const response = proxy(request(path, undefined, { method, headers: { "Next-Action": "40abc123" } }));
        expect(response.status, `${method} ${path}`).toBe(403);
        expect(response.headers.get("cache-control")).toBe("no-store");
      }
    }
  });

  it("allows POST only to the signup form and the Stripe webhook", () => {
    for (const path of ["/api/join", "/api/webhooks/stripe"]) {
      expect(passes(proxy(request(path, undefined, { method: "POST" }))), path).toBe(true);
    }
    for (const path of ["/", "/cart", "/admin", "/account", "/auth/logout", "/checkout/cancel", "/policies/privacy", "/api/join/x", "/api/join/"]) {
      const response = proxy(request(path, undefined, { method: "POST" }));
      expect(response.status, path).toBe(403);
      expect(response.headers.get("cache-control"), path).toBe("no-store");
    }
  });

  it("refuses every other method, even on allowed paths", () => {
    for (const method of ["PUT", "PATCH", "DELETE", "OPTIONS"]) {
      for (const path of ["/", "/api/join", "/cart"]) {
        expect(proxy(request(path, undefined, { method })).status, `${method} ${path}`).toBe(403);
      }
    }
  });

  it("allows the dev server's own files only under next dev", () => {
    vi.stubEnv("NODE_ENV", "development");
    for (const path of ["/_next/webpack-hmr", "/_next/static/chunks/a.js", "/__nextjs_font/x.woff2", "/__nextjs_original-stack-frames"]) {
      expect(passes(get(path)), path).toBe(true);
    }
    expectRedirectHome(get("/cart"), "/cart in development");

    vi.stubEnv("NODE_ENV", "production");
    expectRedirectHome(get("/_next/webpack-hmr"), "/_next/webpack-hmr in production");
  });

  it("builds the redirect from the site URL, not the request host (direct Lambda URL requests)", () => {
    const response = proxy(
      new NextRequest("https://abc123.lambda-url.us-west-2.on.aws/cart", { headers: { host: "abc123.lambda-url.us-west-2.on.aws" } }),
    );
    expect(location(response).origin).toBe("https://shop.example.com");
  });
});
