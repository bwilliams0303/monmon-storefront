import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, securityHeaderRules, securityHeaders } from "./security-headers";

const production = {
  NODE_ENV: "production",
  NEXT_PUBLIC_SITE_URL: "https://wearmonmon.com",
  IMAGES_CDN_URL: "https://d1234.cloudfront.net/products",
  COGNITO_DOMAIN: "https://monmonweb-production.auth.us-west-2.amazoncognito.com",
};

function directive(csp: string, name: string): string[] | undefined {
  const found = csp.split("; ").find((part) => part.split(" ")[0] === name);
  return found?.split(" ").slice(1);
}

function header(name: string, env = production): string | undefined {
  return securityHeaders(env).find((h) => h.key === name)?.value;
}

describe("contentSecurityPolicy", () => {
  it("allows only this site's scripts, and no eval in production", () => {
    const csp = contentSecurityPolicy(production);
    expect(directive(csp, "script-src")).toEqual(["'self'", "'unsafe-inline'"]);
    expect(directive(csp, "object-src")).toEqual(["'none'"]);
    expect(directive(csp, "base-uri")).toEqual(["'self'"]);
  });

  it("blocks framing by any site", () => {
    expect(directive(contentSecurityPolicy(production), "frame-ancestors")).toEqual(["'none'"]);
  });

  it("allows product photos from the CDN origin only", () => {
    expect(directive(contentSecurityPolicy(production), "img-src")).toEqual([
      "'self'",
      "blob:",
      "data:",
      "https://d1234.cloudfront.net",
    ]);
  });

  it("lets forms go to this site, Stripe Checkout and the Cognito sign-out page", () => {
    expect(directive(contentSecurityPolicy(production), "form-action")).toEqual([
      "'self'",
      "https://checkout.stripe.com",
      "https://monmonweb-production.auth.us-west-2.amazoncognito.com",
    ]);
  });

  it("upgrades insecure requests only on an https site", () => {
    expect(directive(contentSecurityPolicy(production), "upgrade-insecure-requests")).toEqual([]);
    const local = { ...production, NEXT_PUBLIC_SITE_URL: "http://localhost:3000" };
    expect(directive(contentSecurityPolicy(local), "upgrade-insecure-requests")).toBeUndefined();
  });

  it("adds eval and the dev server websocket under next dev", () => {
    const csp = contentSecurityPolicy({ ...production, NODE_ENV: "development" });
    expect(directive(csp, "script-src")).toContain("'unsafe-eval'");
    expect(directive(csp, "connect-src")).toEqual(["'self'", "ws:"]);
  });

  it("drops origins that are missing or not URLs", () => {
    const csp = contentSecurityPolicy({ NODE_ENV: "production", IMAGES_CDN_URL: "not a url" });
    expect(directive(csp, "img-src")).toEqual(["'self'", "blob:", "data:"]);
    expect(directive(csp, "form-action")).toEqual(["'self'", "https://checkout.stripe.com"]);
  });
});

describe("securityHeaders", () => {
  it("sends anti-framing and sniffing headers", () => {
    expect(header("X-Frame-Options")).toBe("DENY");
    expect(header("X-Content-Type-Options")).toBe("nosniff");
  });

  it("turns off browser features the site never uses, including payment", () => {
    const policy = header("Permissions-Policy")?.split(", ");
    for (const feature of [
      "camera",
      "microphone",
      "geolocation",
      "browsing-topics",
      "payment",
      "usb",
      "serial",
      "hid",
      "bluetooth",
      "interest-cohort",
    ]) {
      expect(policy, feature).toContain(`${feature}=()`);
    }
  });

  it("isolates the browsing context from windows opened by other sites", () => {
    expect(header("Cross-Origin-Opener-Policy")).toBe("same-origin");
  });

  it("sends HSTS for a year, including subdomains, without preload", () => {
    expect(header("Strict-Transport-Security")).toBe("max-age=31536000");
  });

  it("never claims subdomains or the preload list (send.wearmonmon.com is Klaviyo's, maybe plain http)", () => {
    const value = header("Strict-Transport-Security") ?? "";
    expect(value).not.toMatch(/includeSubDomains/i);
    expect(value).not.toMatch(/preload/i);
    expect(value).toMatch(/^max-age=\d{8,}$/);
  });

  it("sends no HSTS on an http site", () => {
    expect(header("Strict-Transport-Security", { ...production, NEXT_PUBLIC_SITE_URL: "http://localhost:3000" })).toBeUndefined();
  });
});

describe("https only", () => {
  it("allows no http: or ws: source anywhere in the production CSP", () => {
    const csp = contentSecurityPolicy({ ...production, TURNSTILE_SITE_KEY: "site", TURNSTILE_SECRET_KEY: "secret" });
    expect(csp).not.toMatch(/(^|[\s;])(http|ws):/);
    expect(csp).not.toMatch(/http:\/\//);
  });

  it("puts HSTS on the headers of every path, not only some", () => {
    const rule = securityHeaderRules(production).find((r) => r.source === "/:path*");
    expect(rule?.headers.some((h) => h.key === "Strict-Transport-Security")).toBe(true);
  });
});

describe("securityHeaderRules", () => {
  it("skips the CSP on the printable PDFs only", () => {
    const csp = securityHeaderRules(production).find((rule) =>
      rule.headers.some((h) => h.key === "Content-Security-Policy"),
    );
    const pattern = new RegExp(`^${csp!.source}$`);
    expect(pattern.test("/admin/orders/print/labels")).toBe(false);
    expect(pattern.test("/admin/orders/print/packing-slips")).toBe(false);
    expect(pattern.test("/admin/orders")).toBe(true);
    expect(pattern.test("/")).toBe(true);
    expect(pattern.test("/products/classic-tee")).toBe(true);
  });
});

describe("contentSecurityPolicy and Turnstile", () => {
  const origin = "https://challenges.cloudflare.com";
  const keys = { TURNSTILE_SITE_KEY: "site", TURNSTILE_SECRET_KEY: "secret" };

  it("stays tight when Turnstile is off (nothing from Cloudflare, frames still none)", () => {
    for (const env of [production, { ...production, TURNSTILE_SITE_KEY: "site" }, { ...production, TURNSTILE_SECRET_KEY: "secret" }]) {
      const csp = contentSecurityPolicy(env);
      expect(csp).not.toContain("cloudflare");
      expect(directive(csp, "script-src")).toEqual(["'self'", "'unsafe-inline'"]);
      expect(directive(csp, "frame-src")).toEqual(["'none'"]);
    }
  });

  it("allows Turnstile's script and frame, and nothing else new, when both keys are set", () => {
    const csp = contentSecurityPolicy({ ...production, ...keys });
    expect(directive(csp, "script-src")).toEqual(["'self'", "'unsafe-inline'", origin]);
    expect(directive(csp, "frame-src")).toEqual([origin]);
    expect(directive(csp, "connect-src")).toEqual(["'self'"]);
    expect(directive(csp, "default-src")).toEqual(["'self'"]);
  });
});
