import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Stripe from "stripe";
import { resetEnvCache } from "@/lib/env";
import { verifyStripeEvent } from "@/lib/orders/events";
import { POST } from "./route";

const secret = "whsec_test_secret";
const stripe = new Stripe("sk_test_unused");
const eventBody = (livemode: boolean) =>
  JSON.stringify({
    id: "evt_test_1",
    object: "event",
    type: "customer.created",
    livemode,
    data: { object: {} },
  });
const body = eventBody(false);
const liveBody = eventBody(true);

const sign = (payload = body, signingSecret = secret, timestamp?: number) =>
  stripe.webhooks.generateTestHeaderString({ payload, secret: signingSecret, timestamp });

describe("verifyStripeEvent", () => {
  it("accepts a correctly signed body", () => {
    const event = verifyStripeEvent(body, sign(), secret, stripe, "development");
    expect(event.id).toBe("evt_test_1");
  });

  it("rejects a signature made with another secret", () => {
    expect(() => verifyStripeEvent(body, sign(body, "whsec_other"), secret, stripe, "development")).toThrow();
  });

  it("rejects a body that was changed after signing", () => {
    expect(() => verifyStripeEvent(body + " ", sign(), secret, stripe, "development")).toThrow();
  });

  it("rejects a missing signature header", () => {
    expect(() => verifyStripeEvent(body, null, secret, stripe, "development")).toThrow(/Missing/);
  });

  it("rejects a correctly signed event older than five minutes (replay)", () => {
    const stale = sign(body, secret, Math.floor(Date.now() / 1000) - 6 * 60);
    expect(() => verifyStripeEvent(body, stale, secret, stripe, "development")).toThrow();
  });

  it("only accepts live events in production and test events everywhere else", () => {
    expect(verifyStripeEvent(liveBody, sign(liveBody), secret, stripe, "production").livemode).toBe(true);
    expect(() => verifyStripeEvent(body, sign(), secret, stripe, "production")).toThrow(/Test mode/);
    for (const stage of ["development", "staging"] as const) {
      expect(() => verifyStripeEvent(liveBody, sign(liveBody), secret, stripe, stage)).toThrow(
        /Live mode/,
      );
    }
  });
});

describe("verifyStripeEvent, production on test keys", () => {
  it("accepts test events and refuses live ones", () => {
    expect(verifyStripeEvent(body, sign(), secret, stripe, "production", true).livemode).toBe(false);
    expect(() =>
      verifyStripeEvent(liveBody, sign(liveBody), secret, stripe, "production", true),
    ).toThrow(/Live mode/);
  });

  it("does not change staging or development", () => {
    for (const stage of ["development", "staging"] as const) {
      expect(verifyStripeEvent(body, sign(), secret, stripe, stage, true).livemode).toBe(false);
      expect(() => verifyStripeEvent(liveBody, sign(liveBody), secret, stripe, stage, true)).toThrow(
        /Live mode/,
      );
    }
  });
});

describe("POST /api/webhooks/stripe", () => {
  beforeEach(() => {
    const values: Record<string, string> = {
      DATABASE_URL: "postgres://unused@localhost:5432/unused",
      STRIPE_SECRET_KEY: "sk_test_unused",
      STRIPE_WEBHOOK_SECRET: secret,
      AWS_REGION: "us-west-2",
      IMAGES_BUCKET: "bucket",
      IMAGES_CDN_URL: "https://cdn.example.com",
      SES_FROM_EMAIL: "shop@example.com",
      COGNITO_USER_POOL_ID: "pool",
      COGNITO_CLIENT_ID: "client",
      COGNITO_DOMAIN: "domain",
      ADMIN_EMAILS: "a@example.com",
      PASSWORD_RESET_SECRET: "test-password-reset-secret-0123456789",
      SHIPPO_API_TOKEN: "shippo_test_unused",
      NEXT_PUBLIC_SITE_URL: "https://shop.example.com",
    };
    for (const [key, value] of Object.entries(values)) vi.stubEnv(key, value);
    resetEnvCache();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    resetEnvCache();
  });

  const post = (headers: Record<string, string> = {}, payload = body) =>
    POST(new Request("http://localhost/api/webhooks/stripe", { method: "POST", body: payload, headers }));

  it("returns 400 without a signature", async () => {
    expect((await post()).status).toBe(400);
  });

  it("returns 400 for an invalid signature", async () => {
    expect((await post({ "stripe-signature": "t=1,v1=bad" })).status).toBe(400);
  });

  it("returns 200 for a signed event type it does not handle", async () => {
    const response = await post({ "stripe-signature": sign() });
    expect(response.status).toBe(200);
  });

  it("returns 400 for a live event sent to a test stage", async () => {
    expect((await post({ "stripe-signature": sign(liveBody) }, liveBody)).status).toBe(400);
  });
});
