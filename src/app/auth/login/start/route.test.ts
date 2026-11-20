import { beforeEach, describe, expect, it, vi } from "vitest";

const devAuthEnabled = vi.fn();
const writeAuthTx = vi.fn();
vi.mock("@/lib/auth/dev", () => ({
  DEV_SIGNED_OUT_COOKIE: "mm_dev_signed_out",
  devAuthEnabled: () => devAuthEnabled(),
}));
vi.mock("@/lib/auth/config", () => ({ authConfig: () => ({}) }));
vi.mock("@/lib/auth/cookies", () => ({ writeAuthTx: (tx: unknown) => writeAuthTx(tx) }));
vi.mock("@/lib/auth/login", () => ({
  newAuthTx: ({ returnTo }: { returnTo: string | null }) => ({ returnTo: returnTo ?? "/" }),
  buildAuthorizeUrl: () => "https://cognito.example/authorize",
}));
vi.mock("@/lib/auth/sign-in-limit", () => ({ signInRateLimitResponse: async () => null }));
vi.mock("@/lib/site", () => ({ siteUrl: () => "https://shop.example" }));

import { NextRequest } from "next/server";
import { GET } from "./route";

const call = () => GET(new NextRequest("https://shop.example/auth/login/start?returnTo=%2Faccount"));

beforeEach(() => {
  devAuthEnabled.mockReset().mockReturnValue(false);
  writeAuthTx.mockReset();
});

describe("GET /auth/login/start", () => {
  it("with the local dev sign-in override, lifts a local sign-out and returns without Cognito", async () => {
    devAuthEnabled.mockReturnValue(true);
    const response = await call();
    expect(response.headers.get("location")).toBe("https://shop.example/account");
    expect(response.headers.get("set-cookie")).toMatch(/mm_dev_signed_out=;.*Expires=Thu, 01 Jan 1970/i);
    expect(writeAuthTx).not.toHaveBeenCalled();
  });

  it("otherwise goes to Cognito's managed login", async () => {
    const response = await call();
    expect(response.headers.get("location")).toBe("https://cognito.example/authorize");
    expect(writeAuthTx).toHaveBeenCalledTimes(1);
  });
});
