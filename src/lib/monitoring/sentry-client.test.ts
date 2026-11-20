import type { ErrorEvent } from "@sentry/core";
import { describe, expect, it } from "vitest";
import { clientSentryOptions } from "./sentry-client";

describe("clientSentryOptions", () => {
  it("beforeSend removes the guest order token from request.url", () => {
    const token = "3f2b8c1e-9a4d-4b7e-8c21-5d6f7a8b9c0d";
    const options = clientSentryOptions({ dsn: "https://abc123@o1.ingest.sentry.io/1", stage: "production", release: undefined });
    const event = {
      request: { url: `https://example.test/orders/${token}?x=1` },
      exception: { values: [{ type: "Error", value: "boom" }] },
    } as unknown as ErrorEvent;
    const out = options.beforeSend(event, { originalException: new Error("boom") });
    expect(out).not.toBeNull();
    expect(JSON.stringify(out)).not.toContain(token);
  });
});
