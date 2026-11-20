import { beforeEach, describe, expect, it, vi } from "vitest";

const revokeRefreshToken = vi.fn();
const clearSessionCookies = vi.fn();
const clearDiscountCode = vi.fn();
const readTokenCookies = vi.fn();
const authConfig = vi.fn();
vi.mock("@/lib/auth/config", () => ({
  authConfig: () => authConfig(),
}));
vi.mock("@/lib/auth/cookies", () => ({
  clearSessionCookies: () => clearSessionCookies(),
  readTokenCookies: () => readTokenCookies(),
}));
vi.mock("@/lib/cart/store", () => ({ clearDiscountCode: () => clearDiscountCode() }));
const buildLogoutUrl = vi.fn();
const reportError = vi.fn();
vi.mock("@/lib/auth/login", () => ({
  buildLogoutUrl: () => buildLogoutUrl(),
}));
vi.mock("@/lib/monitoring", () => ({ reportError: (...args: unknown[]) => reportError(...args) }));
vi.mock("@/lib/auth/tokens", () => ({
  revokeRefreshToken: (...args: unknown[]) => revokeRefreshToken(...args),
}));
vi.mock("@/lib/site", () => ({ siteUrl: () => "https://shop.example" }));
const devAuthEnabled = vi.fn();
vi.mock("@/lib/auth/dev", () => ({
  DEV_SIGNED_OUT_COOKIE: "mm_dev_signed_out",
  devAuthEnabled: () => devAuthEnabled(),
}));

import { POST } from "./route";
import { NextRequest } from "next/server";

const call = (headers: Record<string, string>) =>
  POST(
    new NextRequest("https://shop.example/auth/logout", {
      method: "POST",
      headers,
    }),
  );

beforeEach(() => {
  authConfig.mockReset().mockReturnValue({ marker: "config" });
  revokeRefreshToken.mockReset();
  clearSessionCookies.mockReset();
  clearDiscountCode.mockReset();
  readTokenCookies.mockReset().mockResolvedValue({ refreshToken: "refresh" });
  buildLogoutUrl.mockReset().mockReturnValue("https://cognito.example/logout");
  reportError.mockReset();
  devAuthEnabled.mockReset().mockReturnValue(false);
});

describe("POST /auth/logout", () => {
  it("still signs out and goes home when the auth config is broken, and reports it", async () => {
    authConfig.mockImplementation(() => {
      throw new Error("COGNITO_DOMAIN is not set");
    });
    const response = await call({ origin: "https://shop.example" });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://shop.example/");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(clearSessionCookies).toHaveBeenCalled();
    expect(clearDiscountCode).toHaveBeenCalled();
    expect(revokeRefreshToken).not.toHaveBeenCalled();
    expect(buildLogoutUrl).not.toHaveBeenCalled();
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(String(reportError.mock.calls[0][0])).toContain("COGNITO_DOMAIN");
  });

  it("with the local dev sign-in override, remembers the sign-out and goes home", async () => {
    devAuthEnabled.mockReturnValue(true);
    const response = await call({ origin: "https://shop.example" });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://shop.example/");
    expect(response.cookies.get("mm_dev_signed_out")?.value).toBe("1");
    expect(clearSessionCookies).toHaveBeenCalled();
    expect(buildLogoutUrl).not.toHaveBeenCalled();
  });

  it("sets no dev sign-out cookie without the override", async () => {
    const response = await call({ origin: "https://shop.example" });
    expect(response.cookies.get("mm_dev_signed_out")).toBeUndefined();
  });

  it("still signs out and goes home when the Cognito logout URL can't be built", async () => {
    buildLogoutUrl.mockImplementation(() => {
      throw new TypeError("Invalid URL");
    });
    const response = await call({ origin: "https://shop.example" });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://shop.example/");
    expect(clearSessionCookies).toHaveBeenCalled();
    expect(clearDiscountCode).toHaveBeenCalled();
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it("still clears the cookies when revoking the refresh token fails", async () => {
    revokeRefreshToken.mockRejectedValue(new Error("network down"));
    const response = await call({ origin: "https://shop.example" });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://cognito.example/logout");
    expect(clearSessionCookies).toHaveBeenCalled();
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it("signs out when the Origin is the site's own", async () => {
    const response = await call({ origin: "https://shop.example" });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://cognito.example/logout");
    expect(revokeRefreshToken).toHaveBeenCalled();
    expect(clearSessionCookies).toHaveBeenCalled();
  });

  it("drops a discount code applied in the cart (promo codes need a signed-in customer)", async () => {
    await call({ origin: "https://shop.example" });
    expect(clearDiscountCode).toHaveBeenCalledTimes(1);
  });

  it("clears nothing for a refused request", async () => {
    await call({ origin: "https://evil.example" });
    expect(clearDiscountCode).not.toHaveBeenCalled();
  });

  it("signs out when Origin is absent but the browser says same-origin", async () => {
    expect((await call({ "sec-fetch-site": "same-origin" })).status).toBe(303);
  });

  it("refuses a foreign Origin, even if sec-fetch-site claims same-origin", async () => {
    const response = await call({
      origin: "https://evil.example",
      "sec-fetch-site": "same-origin",
    });
    expect(response.status).toBe(403);
    expect((await call({ origin: "null" })).status).toBe(403);
  });

  it("refuses requests with neither Origin nor a same-origin Sec-Fetch-Site", async () => {
    const cases: Record<string, string>[] = [
      {},
      { "sec-fetch-site": "cross-site" },
      { "sec-fetch-site": "same-site" },
    ];
    for (const headers of cases) {
      expect((await call(headers)).status, JSON.stringify(headers)).toBe(403);
    }
    expect(revokeRefreshToken).not.toHaveBeenCalled();
    expect(clearSessionCookies).not.toHaveBeenCalled();
  });
});
