import { afterEach, describe, expect, it, vi } from "vitest";
import {
  KLAVIYO_REVISION,
  KlaviyoError,
  NewsletterNotConfiguredError,
  subscribeBody,
  subscribeToList,
} from "./klaviyo";

const email = "jane@example.com";
const deployed = { APP_STAGE: "production", KLAVIYO_PRIVATE_KEY: "pk_test_key", KLAVIYO_LIST_ID: "TRuLpg" };

afterEach(() => vi.restoreAllMocks());

describe("subscribeBody", () => {
  it("subscribes the address to the list for email marketing, with the launch page as source", () => {
    expect(subscribeBody("TRuLpg", email, "Launch page")).toEqual({
      data: {
        type: "profile-subscription-bulk-create-job",
        attributes: {
          custom_source: "Launch page",
          profiles: {
            data: [
              {
                type: "profile",
                attributes: {
                  email,
                  subscriptions: { email: { marketing: { consent: "SUBSCRIBED" } } },
                },
              },
            ],
          },
        },
        relationships: { list: { data: { type: "list", id: "TRuLpg" } } },
      },
    });
  });
});

describe("subscribeToList", () => {
  it("posts one request to Klaviyo with the key, the revision and the body", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));
    await subscribeToList(email, { env: deployed, fetchImpl });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://a.klaviyo.com/api/profile-subscription-bulk-create-jobs");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Klaviyo-API-Key pk_test_key");
    expect(init.headers.revision).toBe(KLAVIYO_REVISION);
    expect(KLAVIYO_REVISION).toBe("2026-10-15");
    expect(JSON.parse(init.body)).toEqual(subscribeBody("TRuLpg", email, "Launch page"));
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("gives up after five seconds", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const fetchImpl = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));
    await subscribeToList(email, { env: deployed, fetchImpl });
    expect(timeout).toHaveBeenCalledWith(5000);
  });

  it("throws an error with only the status when Klaviyo refuses", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(new Response(`rejected ${email}`, { status: 400 }));
    const error = await subscribeToList(email, { env: deployed, fetchImpl }).catch((e) => e);
    expect(error).toBeInstanceOf(KlaviyoError);
    expect(error.status).toBe(400);
    expect(error.message).toBe("Klaviyo answered HTTP 400");
    expect(JSON.stringify([error.message, error.stack])).not.toContain(email);
  });

  it("treats a network failure or timeout as status 0, without the address", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error(`connect ECONNRESET for ${email}`));
    const error = await subscribeToList(email, { env: deployed, fetchImpl }).catch((e) => e);
    expect(error).toBeInstanceOf(KlaviyoError);
    expect(error.status).toBe(0);
    expect(error.message).not.toContain(email);
  });

  it("does not retry", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(null, { status: 503 }));
    await expect(subscribeToList(email, { env: deployed, fetchImpl })).rejects.toBeInstanceOf(KlaviyoError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("subscribeToList without a key", () => {
  it("succeeds in development, logging that nothing was sent and never the address", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const fetchImpl = vi.fn();
    for (const env of [
      { APP_STAGE: "development", KLAVIYO_PRIVATE_KEY: "" },
      { KLAVIYO_PRIVATE_KEY: "" },
      {},
    ]) {
      await subscribeToList(email, { env, fetchImpl });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(3);
    expect(String(log.mock.calls[0][0])).toMatch(/^\[newsletter\] \(not sent: /);
    expect(JSON.stringify(log.mock.calls)).not.toContain(email);
  });

  it("is an error on a deployed stage, so a sign-up is never lost silently", async () => {
    const fetchImpl = vi.fn();
    for (const env of [
      { ...deployed, KLAVIYO_PRIVATE_KEY: "" },
      { ...deployed, KLAVIYO_PRIVATE_KEY: undefined },
      { ...deployed, KLAVIYO_LIST_ID: "" },
      { APP_STAGE: "staging" },
    ]) {
      await expect(subscribeToList(email, { env, fetchImpl })).rejects.toBeInstanceOf(
        NewsletterNotConfiguredError,
      );
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
