import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { buildAuthorizeUrl, buildLogoutUrl, completeLogin, newAuthTx, type AuthConfig } from "./login";
import { signIdToken, testVerifier } from "./test-jwt";

const config: AuthConfig = {
  domain: "https://auth.example.test",
  clientId: "test-client-id",
  redirectUri: "https://shop.example.com/auth/callback",
  logoutUri: "https://shop.example.com/",
};

const verifier = testVerifier();

function tokenFetch(body: unknown, status = 200) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status }));
}

describe("newAuthTx / buildAuthorizeUrl", () => {
  it("builds an authorization-code + PKCE (S256) URL with a fresh state", () => {
    const tx = newAuthTx({ returnTo: "/account/orders/3" });
    const url = new URL(buildAuthorizeUrl(config, tx));
    expect(`${url.origin}${url.pathname}`).toBe("https://auth.example.test/oauth2/authorize");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("client_id")).toBe("test-client-id");
    expect(url.searchParams.get("redirect_uri")).toBe("https://shop.example.com/auth/callback");
    expect(url.searchParams.get("scope")).toBe("openid email profile");
    expect(url.searchParams.get("state")).toBe(tx.state);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toBe(
      createHash("sha256").update(tx.verifier).digest("base64url"),
    );
    // The verifier itself never goes to Cognito at this step.
    expect(url.toString()).not.toContain(tx.verifier);
    expect(url.searchParams.has("identity_provider")).toBe(false);
    expect(tx.returnTo).toBe("/account/orders/3");
    expect(newAuthTx({}).state).not.toBe(tx.state);
  });

  it("can skip the chooser for Google (admin sign-in)", () => {
    const tx = newAuthTx({ returnTo: "/admin", provider: "google" });
    expect(new URL(buildAuthorizeUrl(config, tx)).searchParams.get("identity_provider")).toBe("Google");
    expect(newAuthTx({ provider: "evil" }).provider).toBeUndefined();
  });

  it("sanitizes returnTo (no open redirect)", () => {
    expect(newAuthTx({ returnTo: "https://evil.example" }).returnTo).toBe("/account");
    expect(newAuthTx({ returnTo: "//evil.example" }).returnTo).toBe("/account");
  });

  it("builds the Cognito logout URL", () => {
    const url = new URL(buildLogoutUrl(config));
    expect(url.pathname).toBe("/logout");
    expect(url.searchParams.get("client_id")).toBe("test-client-id");
    expect(url.searchParams.get("logout_uri")).toBe("https://shop.example.com/");
  });
});

describe("completeLogin", () => {
  it("succeeds with a matching state: exchanges the code with the verifier and verifies the token", async () => {
    const tx = newAuthTx({ returnTo: "/account" });
    const fetchFn = tokenFetch({
      id_token: signIdToken(),
      refresh_token: "refresh-1",
      expires_in: 3600,
    });
    const result = await completeLogin({ code: "abc", state: tx.state }, tx, {
      config,
      verifier,
      fetchFn,
    });
    expect(result).toMatchObject({
      kind: "success",
      returnTo: "/account",
      session: { email: "pat@example.com" },
      tokens: { refreshToken: "refresh-1", expiresInSeconds: 3600 },
    });

    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://auth.example.test/oauth2/token");
    const body = new URLSearchParams(init.body as URLSearchParams);
    expect(Object.fromEntries(body)).toEqual({
      client_id: "test-client-id",
      grant_type: "authorization_code",
      code: "abc",
      code_verifier: tx.verifier,
      redirect_uri: "https://shop.example.com/auth/callback",
    });
  });

  it("rejects a state mismatch without exchanging the code", async () => {
    const tx = newAuthTx({});
    const fetchFn = tokenFetch({ id_token: signIdToken() });
    const result = await completeLogin({ code: "abc", state: "attacker-chosen-state" }, tx, {
      config,
      verifier,
      fetchFn,
    });
    expect(result).toEqual({ kind: "error", reason: "state_mismatch" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("rejects a missing state and a missing login cookie", async () => {
    const tx = newAuthTx({});
    const fetchFn = tokenFetch({ id_token: signIdToken() });
    expect(await completeLogin({ code: "abc" }, tx, { config, verifier, fetchFn })).toEqual({
      kind: "error",
      reason: "state_mismatch",
    });
    expect(await completeLogin({ code: "abc", state: tx.state }, null, { config, verifier, fetchFn })).toEqual({
      kind: "error",
      reason: "missing_login_state",
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("rejects a callback without a code", async () => {
    const tx = newAuthTx({});
    const result = await completeLogin({ state: tx.state }, tx, {
      config,
      verifier,
      fetchFn: tokenFetch({}),
    });
    expect(result).toEqual({ kind: "error", reason: "bad_request" });
  });

  it("fails when Cognito rejects the code or the network fails", async () => {
    const tx = newAuthTx({});
    const rejected = await completeLogin({ code: "abc", state: tx.state }, tx, {
      config,
      verifier,
      fetchFn: tokenFetch({ error: "invalid_grant" }, 400),
    });
    expect(rejected).toEqual({ kind: "error", reason: "token_exchange_failed" });

    // A rejected code is the customer's problem; a network failure is ours and must be reported.
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(logged).not.toHaveBeenCalled();
    const down = await completeLogin({ code: "abc", state: tx.state }, tx, {
      config,
      verifier,
      fetchFn: vi.fn(async () => {
        throw new Error("down");
      }),
    });
    expect(down).toEqual({ kind: "error", reason: "token_exchange_failed" });
    expect(logged).toHaveBeenCalledTimes(1);
    expect(String(logged.mock.calls[0][0])).toContain("Cognito token exchange failed");
    logged.mockRestore();
  });

  it("fails when the returned ID token does not verify", async () => {
    const tx = newAuthTx({});
    const result = await completeLogin({ code: "abc", state: tx.state }, tx, {
      config,
      verifier,
      fetchFn: tokenFetch({ id_token: signIdToken({ claims: { aud: "other-client" } }) }),
    });
    expect(result).toEqual({ kind: "error", reason: "invalid_token" });
  });

  it("restarts once on Cognito's first-link error, then gives up", async () => {
    const tx = newAuthTx({ returnTo: "/admin", provider: "google" });
    const description = "Already found an entry for username Google_123";
    const first = await completeLogin(
      { error: "invalid_request", error_description: description },
      tx,
      { config, verifier },
    );
    expect(first.kind).toBe("retry");
    if (first.kind !== "retry") return;
    expect(first.tx).toMatchObject({ returnTo: "/admin", provider: "google", retried: true });
    expect(first.tx.state).not.toBe(tx.state);

    const second = await completeLogin(
      { error: "invalid_request", error_description: description },
      first.tx,
      { config, verifier },
    );
    expect(second).toEqual({ kind: "error", reason: "provider_error" });
  });

  it("does not retry other errors or a mismatched state, and never exchanges a code on an error", async () => {
    const tx = newAuthTx({});
    const fetchFn = tokenFetch({ id_token: signIdToken() });
    expect(
      await completeLogin({ error: "access_denied", code: "abc", state: tx.state }, tx, {
        config,
        verifier,
        fetchFn,
      }),
    ).toEqual({ kind: "error", reason: "provider_error" });
    expect(
      await completeLogin(
        { error: "invalid_request", error_description: "Already found an entry for username x", state: "wrong" },
        tx,
        { config, verifier, fetchFn },
      ),
    ).toEqual({ kind: "error", reason: "provider_error" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("only ever returns to a same-origin path, even if the cookie was tampered with", async () => {
    const tx = { ...newAuthTx({}), returnTo: "https://evil.example/steal" };
    const result = await completeLogin({ code: "abc", state: tx.state }, tx, {
      config,
      verifier,
      fetchFn: tokenFetch({ id_token: signIdToken() }),
    });
    expect(result).toMatchObject({ kind: "success", returnTo: "/account" });
  });
});
