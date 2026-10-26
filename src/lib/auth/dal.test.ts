import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { ID_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from "./constants";
import { signIdToken, testVerifier } from "./test-jwt";

// A tiny cookie jar standing in for next/headers, and redirect/notFound that throw like Next's.
const jar = new Map<string, string>();
const setCalls: [string, string, unknown][] = [];
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    has: (name: string) => jar.has(name),
    set: (name: string, value: string, options: unknown) => {
      setCalls.push([name, value, options]);
      jar.set(name, value);
    },
    delete: (name: string) => void jar.delete(name),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("./verifier", () => ({ idTokenVerifier: () => testVerifier() }));

import { getSession, hasSessionCookie, requireAdmin, requireUser } from "./dal";

const GOOGLE_CLAIMS = {
  "cognito:username": "Google_1234567890",
  identities: [{ providerName: "Google", providerType: "Google", userId: "1234567890" }],
};

/** Signs in as someone by putting a real, correctly signed token in the cookie jar. */
function signInAs(claims: Record<string, unknown>) {
  jar.set(ID_TOKEN_COOKIE, signIdToken({ claims }));
}

beforeEach(() => {
  jar.clear();
  setCalls.length = 0;
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("DATABASE_URL", "postgres://u:p@localhost:5432/x");
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_abc");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_abc");
  vi.stubEnv("AWS_REGION", "us-west-2");
  vi.stubEnv("IMAGES_BUCKET", "b");
  vi.stubEnv("IMAGES_CDN_URL", "https://cdn.example.test");
  vi.stubEnv("SES_FROM_EMAIL", "shop@example.test");
  vi.stubEnv("COGNITO_USER_POOL_ID", "us-west-2_TESTPOOL");
  vi.stubEnv("COGNITO_CLIENT_ID", "test-client-id");
  vi.stubEnv("COGNITO_DOMAIN", "https://auth.example.test/");
  vi.stubEnv("ADMIN_EMAILS", "Owner@Example.com, second@example.com");
  vi.stubEnv("PASSWORD_RESET_SECRET", "test-password-reset-secret-0123456789");
  vi.stubEnv("SHIPPO_API_TOKEN", "shippo_test_abc");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://shop.example.com");
  vi.stubEnv("DEV_AUTH_USER", "");
  resetEnvCache();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetEnvCache();
});

describe("requireAdmin: Google AND allow-list AND admin group", () => {
  it("allows an allow-listed Google user in the admin group", async () => {
    signInAs({ ...GOOGLE_CLAIMS, email: "owner@example.com", "cognito:groups": ["admin"] });
    const admin = await requireAdmin();
    expect(admin).toMatchObject({ email: "owner@example.com", identityProvider: "Google" });
  });

  it("denies (404) an admin-group user on the allow-list who signed in with email/password", async () => {
    signInAs({ email: "owner@example.com", "cognito:groups": ["admin"] });
    await expect(requireAdmin()).rejects.toThrow("NOT_FOUND");
  });

  it("denies (404) a merged account (Google linked to a native user) even in the group and on the list", async () => {
    signInAs({
      email: "owner@example.com",
      "cognito:groups": ["admin"],
      identities: GOOGLE_CLAIMS.identities,
    });
    await expect(requireAdmin()).rejects.toThrow("NOT_FOUND");
  });

  it("denies (404) a Google admin-group user who is not on the allow-list", async () => {
    signInAs({ ...GOOGLE_CLAIMS, email: "stranger@example.com", "cognito:groups": ["admin"] });
    await expect(requireAdmin()).rejects.toThrow("NOT_FOUND");
  });

  it("logs one structured line with a hash of the email when a signed-in non-admin is refused", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    signInAs({ ...GOOGLE_CLAIMS, email: "Stranger@Example.com", "cognito:groups": ["admin"] });
    await expect(requireAdmin("/admin/orders")).rejects.toThrow("NOT_FOUND");

    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0][0]);
    expect(line).not.toMatch(/stranger|example\.com/i);
    expect(JSON.parse(line)).toEqual({
      level: "warn",
      event: "admin_denied",
      path: "/admin/orders",
      emailHash: createHash("sha256").update("stranger@example.com").digest("hex").slice(0, 12),
    });
    warn.mockRestore();
  });

  it("does not log when the visitor is simply signed out", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(requireAdmin()).rejects.toThrow("REDIRECT /auth/login");
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("denies (404) an allow-listed Google user who is not in the admin group", async () => {
    signInAs({ ...GOOGLE_CLAIMS, email: "owner@example.com" });
    await expect(requireAdmin()).rejects.toThrow("NOT_FOUND");
    signInAs({ ...GOOGLE_CLAIMS, email: "owner@example.com", "cognito:groups": ["customers"] });
    await expect(requireAdmin()).rejects.toThrow("NOT_FOUND");
  });

  it("denies an unverified email even with everything else right", async () => {
    signInAs({
      ...GOOGLE_CLAIMS,
      email: "owner@example.com",
      email_verified: false,
      "cognito:groups": ["admin"],
    });
    await expect(requireAdmin()).rejects.toThrow("NOT_FOUND");
  });

  it("sends signed-out visitors to Google sign-in, returning to /admin", async () => {
    await expect(requireAdmin()).rejects.toThrow(
      "REDIRECT /auth/login?returnTo=%2Fadmin&provider=google",
    );
  });

  it("treats a forged token as signed out, not as an admin", async () => {
    jar.set(
      ID_TOKEN_COOKIE,
      signIdToken({
        claims: { ...GOOGLE_CLAIMS, email: "owner@example.com", "cognito:groups": ["admin"] },
        signWithWrongKey: true,
      }),
    );
    await expect(requireAdmin()).rejects.toThrow("REDIRECT /auth/login");
  });

  it("treats an expired token with no refresh token as signed out", async () => {
    jar.set(
      ID_TOKEN_COOKIE,
      signIdToken({
        claims: { ...GOOGLE_CLAIMS, email: "owner@example.com", "cognito:groups": ["admin"] },
        expiresInSeconds: -5,
      }),
    );
    await expect(requireAdmin()).rejects.toThrow("REDIRECT /auth/login");
  });
});

describe("requireUser / getSession", () => {
  it("returns the session for a valid token", async () => {
    signInAs({ email: "pat@example.com" });
    expect((await requireUser()).email).toBe("pat@example.com");
  });

  it("redirects signed-out visitors to sign in with the given return path", async () => {
    await expect(requireUser("/account/orders/5")).rejects.toThrow(
      "REDIRECT /auth/login?returnTo=%2Faccount%2Forders%2F5",
    );
  });

  it("refreshes an expired ID token with the refresh token and stores the new one", async () => {
    jar.set(ID_TOKEN_COOKIE, signIdToken({ expiresInSeconds: -5 }));
    jar.set(REFRESH_TOKEN_COOKIE, "refresh-1");
    const fresh = signIdToken({ claims: { email: "fresh@example.com" } });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ id_token: fresh, expires_in: 3600 }))),
    );

    const session = await getSession();
    expect(session?.email).toBe("fresh@example.com");
    const [name, value, options] = setCalls[0];
    expect(name).toBe(ID_TOKEN_COOKIE);
    expect(value).toBe(fresh);
    expect(options).toMatchObject({ httpOnly: true, sameSite: "lax", maxAge: 3600 });
  });

  it("clears the cookies when the refresh token is no longer accepted", async () => {
    jar.set(ID_TOKEN_COOKIE, signIdToken({ expiresInSeconds: -5 }));
    jar.set(REFRESH_TOKEN_COOKIE, "revoked");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 })),
    );
    expect(await getSession()).toBeNull();
    expect(jar.size).toBe(0);
  });

  it("hasSessionCookie only looks for the cookies (header display)", async () => {
    expect(await hasSessionCookie()).toBe(false);
    jar.set(REFRESH_TOKEN_COOKIE, "x");
    expect(await hasSessionCookie()).toBe(true);
  });
});

describe("dev override cannot grant anything in production", () => {
  it("DEV_AUTH_USER/DEV_AUTH_ADMIN are ignored: no cookies means no session and no admin", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DEV_AUTH_USER", "owner@example.com");
    vi.stubEnv("DEV_AUTH_ADMIN", "true");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
    expect(await getSession()).toBeNull();
    expect(await hasSessionCookie()).toBe(false);
    await expect(requireAdmin()).rejects.toThrow("REDIRECT /auth/login");
  });

  it("in development the override still has to pass the allow-list", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
    vi.spyOn(console, "warn").mockImplementation(() => {});

    vi.stubEnv("DEV_AUTH_USER", "stranger@example.com");
    vi.stubEnv("DEV_AUTH_ADMIN", "true");
    await expect(requireAdmin()).rejects.toThrow("NOT_FOUND");

    vi.stubEnv("DEV_AUTH_USER", "owner@example.com");
    expect((await requireAdmin()).email).toBe("owner@example.com");

    vi.stubEnv("DEV_AUTH_ADMIN", "false");
    await expect(requireAdmin()).rejects.toThrow("NOT_FOUND");
  });
});
