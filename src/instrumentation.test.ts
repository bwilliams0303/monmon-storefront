import { afterEach, describe, expect, it, vi } from "vitest";
import { reportError } from "@/lib/monitoring/report";
import { loadSecrets } from "@/lib/secrets/load";
import { getClient } from "@sentry/core";
import { onRequestError, register } from "./instrumentation";

vi.mock("@/lib/secrets/load", () => ({ loadSecrets: vi.fn(async () => {}) }));
vi.mock("@/lib/monitoring/report", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/monitoring/report")>();
  return { ...actual, reportError: vi.fn(actual.reportError) };
});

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

  it("loads secrets before starting Sentry", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("SENTRY_DSN", "");
    vi.mocked(loadSecrets).mockClear();
    await register();
    expect(loadSecrets).toHaveBeenCalledTimes(1);
  });

  it("keeps starting when secrets cannot load", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("SENTRY_DSN", "");
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(reportError).mockClear();
    const failure = new Error("Could not load secrets from Parameter Store: ThrottlingException");
    vi.mocked(loadSecrets).mockRejectedValueOnce(failure);
    await expect(register()).resolves.toBeUndefined();
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledWith(failure, { label: "Secrets failed to load at startup" });
  });

  it("does not load secrets outside the Node.js runtime", async () => {
    vi.stubEnv("NEXT_RUNTIME", "edge");
    vi.mocked(loadSecrets).mockClear();
    await register();
    expect(loadSecrets).not.toHaveBeenCalled();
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
