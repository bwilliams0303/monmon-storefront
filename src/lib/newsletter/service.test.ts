import { beforeEach, describe, expect, it, vi } from "vitest";

const enqueue = vi.fn();
vi.mock("./outbox", () => ({ enqueue: (...args: unknown[]) => enqueue(...args) }));
const reportError = vi.fn();
vi.mock("@/lib/monitoring", () => ({ reportError: (...args: unknown[]) => reportError(...args) }));
vi.mock("@/lib/env", () => ({ env: () => ({}) }));

import { KlaviyoError, type NewsletterClient } from "./klaviyo";
import { getNewsletterClient, sendToKlaviyo, unsubscribe } from "./service";

const db = {} as never;
const fake = () => ({
  subscribe: vi.fn<NewsletterClient["subscribe"]>().mockResolvedValue(undefined),
  unsubscribe: vi.fn<NewsletterClient["unsubscribe"]>().mockResolvedValue(undefined),
});
const item = { email: "a@example.test", action: "subscribe", source: "Website footer" } as const;

beforeEach(() => {
  enqueue.mockReset().mockResolvedValue(undefined);
  reportError.mockReset();
});

describe("sendToKlaviyo", () => {
  it("subscribes through the client with the source", async () => {
    const client = fake();
    expect(await sendToKlaviyo(db, { ...item, source: "About page" }, client)).toBe("sent");
    expect(client.subscribe).toHaveBeenCalledWith("a@example.test", "About page");
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("unsubscribes through the client", async () => {
    const client = fake();
    expect(await sendToKlaviyo(db, { ...item, action: "unsubscribe", source: "Admin removal" }, client)).toBe("sent");
    expect(client.unsubscribe).toHaveBeenCalledWith("a@example.test");
  });

  it("queues the request when Klaviyo fails for a temporary reason", async () => {
    const client = fake();
    const failure = new KlaviyoError(503, true);
    client.subscribe.mockRejectedValue(failure);
    expect(await sendToKlaviyo(db, item, client)).toBe("queued");
    expect(enqueue).toHaveBeenCalledWith(db, item, failure);
    expect(reportError).not.toHaveBeenCalled();
  });

  it("queues on a timeout (status 0) and on 429", async () => {
    for (const status of [0, 429]) {
      const client = fake();
      client.subscribe.mockRejectedValue(new KlaviyoError(status, true));
      expect(await sendToKlaviyo(db, item, client)).toBe("queued");
    }
    expect(enqueue).toHaveBeenCalledTimes(2);
  });

  it("reports a permanent refusal once and does not queue it", async () => {
    const client = fake();
    client.subscribe.mockRejectedValue(new KlaviyoError(400, false));
    expect(await sendToKlaviyo(db, item, client)).toBe("rejected");
    expect(enqueue).not.toHaveBeenCalled();
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(reportError.mock.calls[0][1])).not.toContain("example.test");
  });

  it("only logs when there is no Klaviyo key (local development)", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    expect(await sendToKlaviyo(db, item, null)).toBe("logged");
    expect(await unsubscribe(db, "a@example.test")).toBe("logged");
    expect(info.mock.calls.flat().join(" ")).not.toContain("example.test");
    info.mockRestore();
    expect(getNewsletterClient()).toBeNull();
  });
});
