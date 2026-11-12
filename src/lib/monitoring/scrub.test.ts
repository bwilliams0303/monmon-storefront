import type { ErrorEvent, TransactionEvent } from "@sentry/core";
import { describe, expect, it } from "vitest";
import { sentryDsn, sentryStage, serverSentryOptions, TRACES_SAMPLE_RATE } from "./sentry-options";
import { scrubBreadcrumb, scrubEvent } from "./scrub";

const STRIPE_KEY = "sk_test_51HabcdefghijklmnopQRS";
const JWT = "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.c2lnbmF0dXJlMTIz";

function errorEvent(): ErrorEvent {
  return {
    type: undefined,
    message: `Could not email jane.doe@example.com using ${STRIPE_KEY}`,
    transaction: "GET /account/orders/5?code=123456",
    server_name: "ip-10-0-0-1",
    user: { id: "42", email: "jane.doe@example.com", ip_address: "203.0.113.9" },
    request: {
      method: "POST",
      url: "https://wearmonmon.com/auth/callback?code=ONETIME&state=abc#frag",
      headers: { cookie: "mm_id=SECRETCOOKIE", authorization: `Bearer ${JWT}`, "user-agent": "x" },
      cookies: { mm_id: "SECRETCOOKIE" },
      data: { email: "jane.doe@example.com" },
      query_string: "code=ONETIME",
    },
    tags: { path: "/x", note: "owner is bob@example.com" },
    extra: { detail: `token=${JWT}`, nested: { deep: "value" } },
    exception: {
      values: [
        {
          type: "Error",
          value: `db failed: postgres://app_user:hunter2@db.example.com/mm for jane.doe@example.com`,
          stacktrace: {
            frames: [
              {
                filename: "app:///_next/static/chunks/a.js?v=secret",
                abs_path: "https://wearmonmon.com/_next/static/chunks/a.js?token=abc",
                function: "handler",
                vars: { password: "hunter2", email: "jane.doe@example.com" },
              },
            ],
          },
        },
      ],
    },
    breadcrumbs: [
      { category: "fetch", message: "GET /api?email=jane.doe@example.com", data: { url: "/cart?code=SUMMER10&x=1", status_code: 200, body: "secret" } },
      { category: "console", message: `login ${STRIPE_KEY}` },
    ],
  } as unknown as ErrorEvent;
}

describe("scrubEvent", () => {
  it("removes emails, tokens, keys and connection strings from every text field", () => {
    const out = JSON.stringify(scrubEvent(errorEvent()));
    for (const secret of [
      "jane.doe@",
      STRIPE_KEY,
      JWT,
      "hunter2",
      "app_user",
      "ONETIME",
      "SECRETCOOKIE",
      "SUMMER10",
      "code=123456",
      "203.0.113.9",
      "ip-10-0-0-1",
      "bob@",
    ]) {
      expect(out, secret).not.toContain(secret);
    }
  });

  it("deletes the user, request headers, cookies, body and query string", () => {
    const out = scrubEvent(errorEvent());
    expect(out?.user).toBeUndefined();
    expect(out?.server_name).toBeUndefined();
    expect(out?.request).toEqual({ method: "POST", url: "https://wearmonmon.com/auth/callback" });
  });

  it("drops stack-frame variables and query strings in file names", () => {
    const frame = scrubEvent(errorEvent())?.exception?.values?.[0]?.stacktrace?.frames?.[0];
    expect(frame?.vars).toBeUndefined();
    expect(frame?.abs_path).toBe("https://wearmonmon.com/_next/static/chunks/a.js");
    expect(frame?.filename).toBe("app:///_next/static/chunks/a.js");
    expect(frame?.function).toBe("handler");
  });

  it("keeps useful context: transaction path, tags, numbers in breadcrumbs", () => {
    const out = scrubEvent(errorEvent());
    expect(out?.transaction).toBe("GET /account/orders/5");
    expect(out?.tags?.path).toBe("/x");
    expect(out?.breadcrumbs?.[0]?.data).toEqual({ url: "/cart", status_code: 200 });
  });

  it("scrubs spans of a transaction", () => {
    const event = {
      type: "transaction",
      transaction: "GET /products/[slug]",
      contexts: { trace: { data: { "http.route": "/products/[slug]", "url.full": "https://x.test/p?email=a@b.co", "http.query": "?a=1" } } },
      spans: [
        { description: "GET https://api.stripe.com/v1/x?key=1 for a@b.co", data: { "http.url": "https://api.stripe.com/v1?secret=1", "db.statement": "select * from users where email = 'a@b.co'", status: 200 } },
      ],
    } as unknown as TransactionEvent;
    const out = JSON.stringify(scrubEvent(event));
    expect(out).not.toContain("a@b.co");
    expect(out).not.toContain("select *");
    expect(out).not.toContain("secret=1");
    expect(out).not.toContain("email=");
    expect(out).toContain("/products/[slug]");
  });

  it("drops the event instead of leaking it when scrubbing fails", () => {
    const broken = { exception: { values: [{ stacktrace: { get frames(): never { throw new Error("x"); } } }] } };
    expect(scrubEvent(broken as unknown as ErrorEvent)).toBeNull();
  });
});

describe("scrubEvent guest order token", () => {
  const token = "3f2b8c1e-9a4d-4b7e-8c21-5d6f7a8b9c0d";

  it("removes the UUID from the request url, breadcrumbs, spans and transaction", () => {
    const event = {
      transaction: `/orders/${token}`,
      request: { method: "GET", url: `https://example.test/orders/${token}?x=1` },
      breadcrumbs: [{ category: "navigation", data: { to: `/orders/${token}` } }],
      spans: [
        {
          description: `GET /orders/${token}`,
          data: { "http.target": `/orders/${token}` },
        },
      ],
    } as unknown as TransactionEvent;
    const out = scrubEvent(event);
    expect(out).not.toBeNull();
    expect(JSON.stringify(out)).not.toContain(token);
  });
});

describe("scrubBreadcrumb", () => {
  it("redacts the message and drops nested and sensitive data", () => {
    const crumb = scrubBreadcrumb({
      message: "sent to jane@example.com",
      data: { url: "https://a.test/x?token=1", nested: { a: 1 }, email: "jane@example.com", count: 2 },
    });
    expect(crumb).toEqual({ message: "sent to j***@example.com", data: { url: "https://a.test/x", count: 2 } });
  });
});

describe("server options", () => {
  const input = { dsn: "https://k@o1.ingest.sentry.io/2", release: "abc" } as const;

  it("send no PII, tag the stage and release, and scrub", () => {
    const options = serverSentryOptions({ ...input, stage: "production" });
    expect(options.sendDefaultPii).toBe(false);
    expect(options.environment).toBe("production");
    expect(options.release).toBe("abc");
    expect(options.beforeSend({ user: { email: "a@b.co" } } as unknown as ErrorEvent)?.user).toBeUndefined();
  });

  it("sample traces only where the rate says so, and never replay", () => {
    expect(serverSentryOptions({ ...input, stage: "production" }).tracesSampleRate).toBe(TRACES_SAMPLE_RATE.production);
    expect(serverSentryOptions({ ...input, stage: "development" }).tracesSampleRate).toBeUndefined();
    expect("replaysSessionSampleRate" in serverSentryOptions({ ...input, stage: "production" })).toBe(false);
  });
});

describe("sentryDsn and sentryStage", () => {
  it("accepts a real DSN and rejects blanks, placeholders and junk", () => {
    expect(sentryDsn("https://abc123@o123.ingest.us.sentry.io/456")).toBe("https://abc123@o123.ingest.us.sentry.io/456");
    for (const bad of [undefined, "", "  ", "placeholder", "changeme", "http://abc@host/1", "https://host/1"]) {
      expect(sentryDsn(bad), String(bad)).toBeUndefined();
    }
  });

  it("falls back to development for an unknown stage", () => {
    expect(sentryStage("production")).toBe("production");
    expect(sentryStage("staging")).toBe("staging");
    expect(sentryStage(undefined)).toBe("development");
    expect(sentryStage("prod")).toBe("development");
  });
});
