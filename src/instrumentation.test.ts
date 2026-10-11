import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequestError } from "./instrumentation";

afterEach(() => {
  vi.restoreAllMocks();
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
