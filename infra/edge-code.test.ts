import { describe, expect, it } from "vitest";
import {
  CLIENT_IP_HEADER as APP_CLIENT_IP_HEADER,
  ORIGIN_VERIFY_HEADER as APP_ORIGIN_VERIFY_HEADER,
} from "../src/lib/origin-lock";
import { securityHeaders } from "../src/lib/security-headers";
import {
  CLIENT_IP_HEADER,
  HSTS_VALUE,
  ORIGIN_VERIFY_HEADER,
  viewerRequestCode,
  viewerResponseCode,
} from "./edge-code";

// Runs the generated function bodies the way CloudFront does: SST puts the body at the top of
// `handler(event)`. A body that falls through reaches the rest of the handler, which here returns
// the request.
const authorization = `Basic ${Buffer.from("monmon:pw").toString("base64")}`;
const options = { originVerify: "secret-value" };

type Headers = Record<string, { value: string; multiValue?: unknown }>;
type Challenge = { statusCode: number; headers: Record<string, { value: string }> };
type Forwarded = { request: { headers: Headers } };

function runRequest(code: string, uri: string, headers: Headers = {}, ip = "203.0.113.9"): Challenge | Forwarded {
  const handler = new Function("event", `${code}\nreturn { request: event.request };`);
  return handler({ request: { uri, headers }, viewer: { ip } });
}

function forwarded(code: string, uri: string, headers?: Headers, ip?: string): Headers {
  return (runRequest(code, uri, headers, ip) as Forwarded).request.headers;
}

function runResponse(headers: Headers): Headers {
  const handler = new Function("event", `${viewerResponseCode()}\nreturn event.response;`);
  return handler({ response: { headers } }).headers;
}

describe("origin lock headers (every stage)", () => {
  const code = viewerRequestCode(options);

  it("uses the same header names as the app", () => {
    expect(ORIGIN_VERIFY_HEADER).toBe(APP_ORIGIN_VERIFY_HEADER);
    expect(CLIENT_IP_HEADER).toBe(APP_CLIENT_IP_HEADER);
  });

  it("adds the secret and the viewer's address", () => {
    const headers = forwarded(code, "/");
    expect(headers[ORIGIN_VERIFY_HEADER]).toEqual({ value: "secret-value" });
    expect(headers[CLIENT_IP_HEADER]).toEqual({ value: "203.0.113.9" });
  });

  it("overwrites anything the viewer sent, including repeated headers", () => {
    const headers = forwarded(
      code,
      "/",
      {
        [ORIGIN_VERIFY_HEADER]: { value: "guess", multiValue: [{ value: "guess" }, { value: "other" }] },
        [CLIENT_IP_HEADER]: { value: "1.2.3.4" },
        "x-forwarded-for": { value: "1.2.3.4" },
      },
      "198.51.100.7",
    );
    expect(headers[ORIGIN_VERIFY_HEADER]).toEqual({ value: "secret-value" });
    expect(headers[CLIENT_IP_HEADER]).toEqual({ value: "198.51.100.7" });
  });

  it("asks for no password", () => {
    for (const uri of ["/", "/admin", "/api/webhooks/stripe"]) {
      expect("statusCode" in runRequest(code, uri), uri).toBe(false);
    }
  });

  it("puts the secret in the code as a string literal, whatever characters it has", () => {
    const tricky = viewerRequestCode({ originVerify: `a"b\\c'd` });
    expect(forwarded(tricky, "/")[ORIGIN_VERIFY_HEADER].value).toBe(`a"b\\c'd`);
  });
});

describe("staging password", () => {
  const code = viewerRequestCode({ ...options, stagingAuthorization: authorization });
  const withAuth = (value: string): Headers => ({ authorization: { value } });
  const outcome = (uri: string, headers?: Headers) => {
    const result = runRequest(code, uri, headers);
    return "statusCode" in result ? result.statusCode : "next";
  };

  it("refuses a missing or wrong password everywhere else", () => {
    expect(outcome("/")).toBe(401);
    expect(outcome("/admin")).toBe(401);
    expect(outcome("/_next/static/a.js")).toBe(401);
    expect(outcome("/", withAuth(`Basic ${Buffer.from("monmon:x").toString("base64")}`))).toBe(401);
    expect(outcome("/", withAuth("Bearer abc"))).toBe(401);
  });

  it("accepts the right password", () => {
    expect(outcome("/", withAuth(authorization))).toBe("next");
    expect(outcome("/admin/orders", withAuth(authorization))).toBe("next");
  });

  it("challenges with a sign-in box, uncached and unindexed", () => {
    const result = runRequest(code, "/") as Challenge;
    expect(result.headers["www-authenticate"].value).toMatch(/^Basic realm=/);
    expect(result.headers["cache-control"].value).toBe("no-store");
    expect(result.headers["x-robots-tag"].value).toBe("noindex, nofollow");
    expect(result.headers["x-content-type-options"].value).toBe("nosniff");
    expect(result.headers["strict-transport-security"].value).toBe(HSTS_VALUE);
  });

  it("skips the password only for the Stripe webhook and the email images", () => {
    for (const uri of ["/api/webhooks/stripe", "/email-images/12.jpg", "/brand/mon-mon-logo.png"]) {
      expect(outcome(uri), uri).toBe("next");
    }
    for (const uri of [
      "/api/webhooks/stripe/",
      "/api/webhooks/stripe/x",
      "/email-images/../admin",
      "/email-images/12.jpg/x",
      "/email-images/0.jpg",
      "/email-images/12.png",
      "/brand/../admin.png",
      "/brand/a/b.png",
      "/brand/logo.jpg",
    ]) {
      expect(outcome(uri), uri).toBe(401);
    }
  });

  it("still adds the origin headers on the paths that skip the password, and on a good password", () => {
    for (const [uri, headers] of [
      ["/api/webhooks/stripe", undefined],
      ["/", withAuth(authorization)],
    ] as const) {
      const sent = forwarded(code, uri, headers);
      expect(sent[ORIGIN_VERIFY_HEADER]).toEqual({ value: "secret-value" });
      expect(sent[CLIENT_IP_HEADER]).toEqual({ value: "203.0.113.9" });
    }
  });

  it("checks the password before touching any header", () => {
    expect(code.indexOf("statusCode: 401")).toBeLessThan(code.indexOf(ORIGIN_VERIFY_HEADER));
  });
});

describe("static file response headers", () => {
  it("fills in nosniff and HSTS when the origin sent neither", () => {
    const headers = runResponse({ "content-type": { value: "text/javascript" } });
    expect(headers["x-content-type-options"]).toEqual({ value: "nosniff" });
    expect(headers["strict-transport-security"]).toEqual({ value: HSTS_VALUE });
  });

  it("leaves headers the origin already sent alone", () => {
    const headers = runResponse({
      "x-content-type-options": { value: "nosniff" },
      "strict-transport-security": { value: "max-age=1" },
    });
    expect(headers["strict-transport-security"]).toEqual({ value: "max-age=1" });
  });

  it("sends the same HSTS value as the app", () => {
    const app = securityHeaders({ NEXT_PUBLIC_SITE_URL: "https://wearmonmon.com" }).find(
      (header) => header.key === "Strict-Transport-Security",
    );
    expect(HSTS_VALUE).toBe(app?.value);
  });
});
