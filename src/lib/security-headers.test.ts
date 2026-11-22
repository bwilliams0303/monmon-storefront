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

  it("allows the hero video from this site and the CDN origin only", () => {
    expect(directive(contentSecurityPolicy(production), "media-src")).toEqual(["'self'", "https://d1234.cloudfront.net"]);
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

  it("lets the browser upload videos to the images bucket (virtual-hosted address) on deployed stages", () => {
    const csp = contentSecurityPolicy({
      ...production,
      IMAGES_BUCKET: "monmon-prod-images-abc123",
      IMAGES_BUCKET_REGION: "us-west-2",
    });
    expect(directive(csp, "connect-src")).toEqual([
      "'self'",
      "https://monmon-prod-images-abc123.s3.us-west-2.amazonaws.com",
    ]);
  });

  it("allows the S3 emulator locally, and no S3 origin when nothing is configured", () => {
    const local = contentSecurityPolicy({
      NODE_ENV: "production",
      S3_ENDPOINT: "http://localhost:9090",
      IMAGES_BUCKET: "monmon-images",
    });
    expect(directive(local, "connect-src")).toEqual(["'self'", "http://localhost:9090"]);
    expect(directive(contentSecurityPolicy({ NODE_ENV: "production", IMAGES_BUCKET: "b" }), "connect-src")).toEqual([
      "'self'",
    ]);
  });

  it("refuses a bucket or region that isn't a plain name", () => {
    const csp = contentSecurityPolicy({
      NODE_ENV: "production",
      IMAGES_BUCKET: "evil.com/x ",
      IMAGES_BUCKET_REGION: "us-west-2",
    });
    expect(directive(csp, "connect-src")).toEqual(["'self'"]);
  });

  it("drops origins that are missing or not URLs", () => {
    const csp = contentSecurityPolicy({ NODE_ENV: "production", IMAGES_CDN_URL: "not a url" });
    expect(directive(csp, "img-src")).toEqual(["'self'", "blob:", "data:"]);
    expect(directive(csp, "media-src")).toEqual(["'self'"]);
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
    expect(header("Strict-Transport-Security")).toBe("max-age=31536000; includeSubDomains");
  });

  it("sends no HSTS on an http site", () => {
    expect(header("Strict-Transport-Security", { ...production, NEXT_PUBLIC_SITE_URL: "http://localhost:3000" })).toBeUndefined();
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

describe("Google tag and Meta Pixel", () => {
  it("allows Google's and Meta's hosts on production only", () => {
    const csp = contentSecurityPolicy({ ...production, APP_STAGE: "production" });
    expect(directive(csp, "script-src")).toContain("https://*.googletagmanager.com");
    expect(directive(csp, "connect-src")).toContain("https://*.google-analytics.com");
    expect(directive(csp, "img-src")).toContain("https://*.g.doubleclick.net");
    expect(directive(csp, "frame-src")).toEqual([
      "https://www.googletagmanager.com",
      "https://td.doubleclick.net",
      "https://www.facebook.com",
    ]);
    expect(directive(csp, "script-src")).toContain("https://connect.facebook.net");
    expect(directive(csp, "img-src")).toContain("https://www.facebook.com");
    expect(directive(csp, "connect-src")).toEqual(
      expect.arrayContaining(["https://www.facebook.com", "https://connect.facebook.net"]),
    );

    for (const stage of ["staging", "development", undefined]) {
      expect(contentSecurityPolicy({ ...production, APP_STAGE: stage })).not.toMatch(/google|facebook/);
    }
  });
});
