import { afterEach, describe, expect, it, vi } from "vitest";
import { getClient } from "@sentry/core";
import { onRequestError, register } from "./instrumentation";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("register", () => {
  it("starts nothing without a DSN", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("SENTRY_DSN", "");
    await register();
    expect(getClient()).toBeUndefined();
  });

  it("does nothing outside the Node.js runtime", async () => {
    vi.stubEnv("NEXT_RUNTIME", "edge");
    await expect(register()).resolves.toBeUndefined();
  });
});

describe("onRequestError", () => {
  it("logs one structured line and ignores request headers", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = Object.assign(new Error("db down"), { digest: "d1g3st" });

    await onRequestError(
      error,
      {
        path: "/account/orders/5?token=abc",
        method: "GET",
        headers: { cookie: "mm_id=SECRETCOOKIE", authorization: "Bearer SECRETTOKEN" },
      },
      {
        routerKind: "App Router",
        routePath: "/account/orders/[id]",
        routeType: "render",
        renderSource: "react-server-components",
        revalidateReason: undefined,
      },
    );

    expect(spy).toHaveBeenCalledTimes(1);
    const line = String(spy.mock.calls[0]?.[0]);
    expect(line).not.toContain("SECRET");
    expect(JSON.parse(line)).toMatchObject({
      level: "error",
      message: "db down",
      digest: "d1g3st",
      path: "/account/orders/5",
      method: "GET",
      routeType: "render",
      routePath: "/account/orders/[id]",
    });
  });
});
