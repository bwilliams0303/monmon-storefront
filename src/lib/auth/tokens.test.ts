import { afterEach, describe, expect, it, vi } from "vitest";
import { exchangeCode, refreshTokens, resolveSession, revokeRefreshToken, verifyIdToken } from "./tokens";
import { signIdToken, testVerifier, TEST_ISSUER } from "./test-jwt";

const endpoint = { domain: "https://auth.example.test", clientId: "test-client-id" };

function tokenResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

describe("verifyIdToken", () => {
  const verifier = testVerifier();

  it("accepts a valid token and maps its claims", async () => {
    const token = signIdToken({
      claims: { name: "Pat", "cognito:groups": ["admin"] },
    });
    expect(await verifyIdToken(token, verifier)).toEqual({
      sub: "11111111-2222-3333-4444-555555555555",
      email: "pat@example.com",
      emailVerified: true,
      name: "Pat",
      groups: ["admin"],
      identityProvider: "Cognito",
    });
  });

  it("rejects an expired token", async () => {
    expect(await verifyIdToken(signIdToken({ expiresInSeconds: -60 }), verifier)).toBeNull();
  });

  it("rejects a token for another app client (wrong audience)", async () => {
    expect(await verifyIdToken(signIdToken({ claims: { aud: "someone-elses-client" } }), verifier)).toBeNull();
  });

  it("rejects a token from another issuer", async () => {
    const token = signIdToken({
      claims: { iss: TEST_ISSUER.replace("TESTPOOL", "OTHERPOOL") },
    });
    expect(await verifyIdToken(token, verifier)).toBeNull();
  });

  it("rejects an access token presented as an ID token", async () => {
    expect(await verifyIdToken(signIdToken({ claims: { token_use: "access" } }), verifier)).toBeNull();
  });

  it("rejects a token signed with a different key", async () => {
    expect(await verifyIdToken(signIdToken({ signWithWrongKey: true }), verifier)).toBeNull();
  });

  it("rejects a tampered payload (claims edited after signing)", async () => {
    const [header, payload, signature] = signIdToken().split(".");
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
    claims["cognito:groups"] = ["admin"];
    const forged = [header, Buffer.from(JSON.stringify(claims)).toString("base64url"), signature].join(".");
    expect(await verifyIdToken(forged, verifier)).toBeNull();
  });

  it("rejects alg=none and garbage", async () => {
    const [, payload] = signIdToken().split(".");
    const none = `${Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url")}.${payload}.`;
    expect(await verifyIdToken(none, verifier)).toBeNull();
    expect(await verifyIdToken("not.a.jwt", verifier)).toBeNull();
    expect(await verifyIdToken("", verifier)).toBeNull();
  });

  it("rejects a valid token that lacks an email", async () => {
    expect(await verifyIdToken(signIdToken({ claims: { email: undefined } }), verifier)).toBeNull();
  });

  it("only calls a Google_ user a Google user when the identities claim agrees", async () => {
    const google = await verifyIdToken(
      signIdToken({
        claims: {
          "cognito:username": "Google_1234",
          identities: [{ providerName: "Google", providerType: "Google", userId: "1234" }],
        },
      }),
      verifier,
    );
    expect(google?.identityProvider).toBe("Google");

    const spoofedName = await verifyIdToken(
      signIdToken({ claims: { "cognito:username": "Google_1234" } }),
      verifier,
    );
    expect(spoofedName?.identityProvider).toBe("Cognito");

    // A native user that Google was linked to signs in as a native user.
    const merged = await verifyIdToken(
      signIdToken({
        claims: { identities: [{ providerName: "Google", providerType: "Google", userId: "1234" }] },
      }),
      verifier,
    );
    expect(merged?.identityProvider).toBe("Cognito");
  });

  it("reads email_verified as a boolean or a string", async () => {
    const asString = await verifyIdToken(signIdToken({ claims: { email_verified: "true" } }), verifier);
    expect(asString?.emailVerified).toBe(true);
    const missing = await verifyIdToken(signIdToken({ claims: { email_verified: undefined } }), verifier);
    expect(missing?.emailVerified).toBe(false);
    const no = await verifyIdToken(signIdToken({ claims: { email_verified: false } }), verifier);
    expect(no?.emailVerified).toBe(false);
  });
});

describe("resolveSession", () => {
  const verifier = testVerifier();

  it("uses a valid ID token without calling Cognito", async () => {
    const fetchFn = vi.fn();
    const result = await resolveSession(
      { idToken: signIdToken(), refreshToken: "r" },
      { verifier, endpoint, fetchFn },
    );
    expect(result.session?.email).toBe("pat@example.com");
    expect(result.refreshed).toBeUndefined();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("refreshes when the ID token is expired", async () => {
    const fresh = signIdToken({ claims: { email: "fresh@example.com" } });
    const fetchFn = vi.fn(async () => tokenResponse({ id_token: fresh, expires_in: 3600 }));
    const result = await resolveSession(
      { idToken: signIdToken({ expiresInSeconds: -10 }), refreshToken: "refresh-1" },
      { verifier, endpoint, fetchFn },
    );
    expect(result.session?.email).toBe("fresh@example.com");
    expect(result.refreshed).toMatchObject({ idToken: fresh, expiresInSeconds: 3600 });

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://auth.example.test/oauth2/token");
    const body = new URLSearchParams(init.body as URLSearchParams);
    expect(body.get("grant_type")).toBe("refresh_token");
    expect(body.get("refresh_token")).toBe("refresh-1");
    expect(body.get("client_id")).toBe("test-client-id");
  });

  it("refreshes when the ID token cookie is gone", async () => {
    const fetchFn = vi.fn(async () => tokenResponse({ id_token: signIdToken() }));
    const result = await resolveSession({ refreshToken: "r" }, { verifier, endpoint, fetchFn });
    expect(result.session).not.toBeNull();
    expect(result.refreshed?.expiresInSeconds).toBe(3600);
  });

  it("drops the tokens when the refresh token is rejected", async () => {
    const fetchFn = vi.fn(async () => tokenResponse({ error: "invalid_grant" }, 400));
    const result = await resolveSession(
      { idToken: signIdToken({ expiresInSeconds: -10 }), refreshToken: "revoked" },
      { verifier, endpoint, fetchFn },
    );
    expect(result).toEqual({ session: null, clear: true });
  });

  it("does not trust a refreshed token that fails verification", async () => {
    const fetchFn = vi.fn(async () =>
      tokenResponse({ id_token: signIdToken({ signWithWrongKey: true }) }),
    );
    const result = await resolveSession({ refreshToken: "r" }, { verifier, endpoint, fetchFn });
    expect(result).toEqual({ session: null, clear: true });
  });

  it("signs out for this request but keeps the cookies on a network failure or Cognito 5xx", async () => {
    const failing = vi.fn(async () => {
      throw new Error("network down");
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(
      await resolveSession({ refreshToken: "r" }, { verifier, endpoint, fetchFn: failing }),
    ).toEqual({ session: null });
    expect(String(logged.mock.calls[0][0])).toContain("token refresh failed");
    logged.mockRestore();

    const outage = vi.fn(async () => tokenResponse({}, 503));
    expect(
      await resolveSession({ refreshToken: "r" }, { verifier, endpoint, fetchFn: outage }),
    ).toEqual({ session: null });

    const malformed = vi.fn(async () => tokenResponse({ nope: true }));
    expect(
      await resolveSession({ refreshToken: "r" }, { verifier, endpoint, fetchFn: malformed }),
    ).toEqual({ session: null, clear: true });
  });

  it("returns no session without any tokens, and rejects a bad ID token with no refresh token", async () => {
    expect(await resolveSession({}, { verifier, endpoint })).toEqual({ session: null, clear: false });
    const tampered = await resolveSession(
      { idToken: signIdToken({ signWithWrongKey: true }) },
      { verifier, endpoint },
    );
    expect(tampered).toEqual({ session: null, clear: true });
  });
});

describe("Cognito request timeouts", () => {
  const verifier = testVerifier();

  afterEach(() => vi.restoreAllMocks());

  /** Node's AbortSignal.timeout uses a native timer that fake timers don't drive: make it controllable. */
  function stubTimeout() {
    const controller = new AbortController();
    const spy = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    return {
      spy,
      fire: () => controller.abort(new DOMException("The operation timed out.", "TimeoutError")),
    };
  }

  /** A fetch that never answers: it rejects with the signal's reason once the signal aborts. */
  function hangingFetch() {
    return vi.fn(
      (_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    ) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
  }

  const signalOf = (fetchFn: ReturnType<typeof vi.fn>) =>
    (fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1].signal;

  it("gives the code exchange, refresh and revoke requests an abort signal", async () => {
    const ok = vi.fn(async () => tokenResponse({ id_token: signIdToken() }));
    await exchangeCode(endpoint, { code: "c", verifier: "v", redirectUri: "https://x/cb" }, ok);
    expect(signalOf(ok)).toBeInstanceOf(AbortSignal);

    const refresh = vi.fn(async () => tokenResponse({ id_token: signIdToken() }));
    await refreshTokens(endpoint, "r", refresh);
    expect(signalOf(refresh)).toBeInstanceOf(AbortSignal);

    const revoke = vi.fn(async () => new Response(null, { status: 200 }));
    await revokeRefreshToken(endpoint, "r", revoke);
    expect(signalOf(revoke)).toBeInstanceOf(AbortSignal);
  });

  it("a hung code exchange throws after 5 seconds, like a network failure", async () => {
    const timeout = stubTimeout();
    const fetchFn = hangingFetch();
    const pending = exchangeCode(endpoint, { code: "c", verifier: "v", redirectUri: "x" }, fetchFn);
    const settled = expect(pending).rejects.toMatchObject({ name: "TimeoutError" });
    expect(timeout.spy).toHaveBeenCalledWith(5_000);
    expect(signalOf(fetchFn)?.aborted).toBe(false);
    timeout.fire();
    await settled;
  });

  it("a hung refresh signs out for this request and keeps the cookies", async () => {
    const timeout = stubTimeout();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchFn = hangingFetch();
    const pending = resolveSession({ refreshToken: "r" }, { verifier, endpoint, fetchFn });
    timeout.fire();
    expect(await pending).toEqual({ session: null });
    expect(String(logged.mock.calls[0][0])).toContain("token refresh failed");
  });

  it("a hung revoke is reported and swallowed", async () => {
    const timeout = stubTimeout();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchFn = hangingFetch();
    const pending = revokeRefreshToken(endpoint, "r", fetchFn);
    timeout.fire();
    await expect(pending).resolves.toBeUndefined();
    expect(String(logged.mock.calls[0][0])).toContain("revoke request failed");
  });
});
