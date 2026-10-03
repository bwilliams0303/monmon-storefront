import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Stripe from "stripe";
import { resetEnvCache } from "@/lib/env";
import { verifyStripeEvent } from "@/lib/orders/events";
import { POST } from "./route";

const secret = "whsec_test_secret";
const stripe = new Stripe("sk_test_unused");
const body = JSON.stringify({
  id: "evt_test_1",
  object: "event",
  type: "customer.created",
  data: { object: {} },
});

const sign = (payload = body, signingSecret = secret) =>
  stripe.webhooks.generateTestHeaderString({ payload, secret: signingSecret });

describe("verifyStripeEvent", () => {
  it("accepts a correctly signed body", () => {
    const event = verifyStripeEvent(body, sign(), secret, stripe);
    expect(event.id).toBe("evt_test_1");
  });

  it("rejects a signature made with another secret", () => {
    expect(() => verifyStripeEvent(body, sign(body, "whsec_other"), secret, stripe)).toThrow();
  });

  it("rejects a body that was changed after signing", () => {
    expect(() => verifyStripeEvent(body + " ", sign(), secret, stripe)).toThrow();
  });

  it("rejects a missing signature header", () => {
    expect(() => verifyStripeEvent(body, null, secret, stripe)).toThrow(/Missing/);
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
});
