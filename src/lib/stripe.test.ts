import { beforeEach, describe, expect, it, vi } from "vitest";

const ctor = vi.fn();
vi.mock("stripe", () => ({
  default: class {
    constructor(...args: unknown[]) {
      ctor(...args);
    }
  },
}));
vi.mock("@/lib/env", () => ({ env: () => ({ STRIPE_SECRET_KEY: "sk_test_x" }) }));

// The web Lambda is killed at 45 seconds.
const LAMBDA_LIMIT_MS = 45_000;

describe("getStripe", () => {
  beforeEach(() => {
    ctor.mockClear();
    vi.resetModules();
  });

  it("sets a per-attempt timeout so every retry fits inside the Lambda limit", async () => {
    const { getStripe, STRIPE_CLIENT_OPTIONS } = await import("./stripe");
    getStripe();
    const options = ctor.mock.calls[0][1] as { timeout: number; maxNetworkRetries: number };
    expect(options).toEqual(STRIPE_CLIENT_OPTIONS);
    expect(options.timeout).toBe(8_000);
    expect(options.maxNetworkRetries).toBe(2);
    expect(options.timeout * (options.maxNetworkRetries + 1)).toBeLessThan(LAMBDA_LIMIT_MS);
  });
});
