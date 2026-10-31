import { describe, expect, it, vi } from "vitest";
import { createKlaviyoClient, isRetryableStatus, KLAVIYO_REVISION, KlaviyoError } from "./klaviyo";

function fakeFetch(status: number) {
  return vi.fn(async (...args: [string, RequestInit]) => {
    void args;
    return new Response(null, { status });
  });
}
const client = (f: ReturnType<typeof fakeFetch>) =>
  createKlaviyoClient({ apiKey: "pk_test_key", listId: "Ym3pgi", fetchImpl: f as unknown as typeof fetch });

describe("request shape (Klaviyo's documented JSON:API format)", () => {
  it("subscribe: bulk create job with marketing consent, the list and the source", async () => {
    const f = fakeFetch(202);
    await client(f).subscribe("pat@example.test", "Website footer");
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://a.klaviyo.com/api/profile-subscription-bulk-create-jobs");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      Authorization: "Klaviyo-API-Key pk_test_key",
      revision: KLAVIYO_REVISION,
      "content-type": "application/vnd.api+json",
    });
    expect(JSON.parse(init.body as string)).toEqual({
      data: {
        type: "profile-subscription-bulk-create-job",
        attributes: {
          custom_source: "Website footer",
          profiles: {
            data: [
              {
                type: "profile",
                attributes: {
                  email: "pat@example.test",
                  subscriptions: { email: { marketing: { consent: "SUBSCRIBED" } } },
                },
              },
            ],
          },
        },
        relationships: { list: { data: { type: "list", id: "Ym3pgi" } } },
      },
    });
  });

  it("unsubscribe: bulk delete job for the list", async () => {
    const f = fakeFetch(202);
    await client(f).unsubscribe("pat@example.test");
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://a.klaviyo.com/api/profile-subscription-bulk-delete-jobs");
    expect(JSON.parse(init.body as string)).toEqual({
      data: {
        type: "profile-subscription-bulk-delete-job",
        attributes: {
          profiles: {
            data: [
              {
                type: "profile",
                attributes: {
                  email: "pat@example.test",
                  subscriptions: { email: { marketing: { consent: "UNSUBSCRIBED" } } },
                },
              },
            ],
          },
        },
        relationships: { list: { data: { type: "list", id: "Ym3pgi" } } },
      },
    });
  });
});

describe("errors", () => {
  it.each([
    [429, true],
    [500, true],
    [503, true],
    [400, false],
    [401, false],
    [404, false],
  ])("HTTP %i is retryable: %s", async (status, retryable) => {
    const error = await client(fakeFetch(status))
      .subscribe("a@example.test", "Website footer")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(KlaviyoError);
    expect(error).toMatchObject({ status, retryable });
    expect((error as Error).message).not.toContain("example.test");
    expect(isRetryableStatus(status)).toBe(retryable);
  });

  it("a network failure or timeout is retryable", async () => {
    const f = vi.fn(async (...args: [string, RequestInit]): Promise<Response> => {
      void args;
      throw new DOMException("timed out", "TimeoutError");
    });
    await expect(client(f).unsubscribe("a@example.test")).rejects.toMatchObject({ status: 0, retryable: true });
  });
});
