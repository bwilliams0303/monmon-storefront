import { CognitoJwtVerifier } from "aws-jwt-verify";
import { z } from "zod";
import { reportError } from "@/lib/monitoring";
import { sessionFromClaims, type Session } from "./session";

/** Anything that verifies a Cognito ID token and returns its claims (throws if invalid). */
export type IdTokenVerifier = { verify(token: string): Promise<unknown> };

export type CognitoEndpoint = { domain: string; clientId: string };

export function createIdTokenVerifier(config: { userPoolId: string; clientId: string }) {
  // Checks signature (JWKS from the pool's issuer), issuer, audience (client id),
  // token_use = id and expiry.
  return CognitoJwtVerifier.create({
    userPoolId: config.userPoolId,
    clientId: config.clientId,
    tokenUse: "id",
  });
}

/** The verified session for an ID token, or null for anything invalid, expired or tampered with. */
export async function verifyIdToken(
  token: string,
  verifier: IdTokenVerifier,
): Promise<Session | null> {
  try {
    return sessionFromClaims(await verifier.verify(token));
  } catch {
    return null;
  }
}

const tokenResponseSchema = z.object({
  id_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.number().int().positive().optional(),
});

export type TokenSet = {
  idToken: string;
  /** Only present after a code exchange (refreshing does not return a new one). */
  refreshToken?: string;
  expiresInSeconds: number;
};

type FetchFn = typeof fetch;

/** Cognito answers in well under a second; the web Lambda dies at 45 s, so a hung call must give up early. */
const COGNITO_TIMEOUT_MS = 5_000;

async function postToken(
  endpoint: CognitoEndpoint,
  body: Record<string, string>,
  fetchFn: FetchFn,
): Promise<TokenSet | null> {
  const response = await fetchFn(`${endpoint.domain}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: endpoint.clientId, ...body }),
    cache: "no-store",
    signal: AbortSignal.timeout(COGNITO_TIMEOUT_MS),
  });
  // A 5xx is Cognito having trouble, not a verdict on the token: throw so callers can tell.
  if (response.status >= 500) throw new Error(`Cognito token endpoint returned ${response.status}`);
  if (!response.ok) return null;
  const parsed = tokenResponseSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) return null;
  return {
    idToken: parsed.data.id_token,
    refreshToken: parsed.data.refresh_token,
    expiresInSeconds: parsed.data.expires_in ?? 3600,
  };
}

/** Authorization code + PKCE verifier -> tokens. Null if Cognito rejects it. */
export function exchangeCode(
  endpoint: CognitoEndpoint,
  input: { code: string; verifier: string; redirectUri: string },
  fetchFn: FetchFn = fetch,
): Promise<TokenSet | null> {
  return postToken(
    endpoint,
    {
      grant_type: "authorization_code",
      code: input.code,
      code_verifier: input.verifier,
      redirect_uri: input.redirectUri,
    },
    fetchFn,
  );
}

/** Refresh token -> a fresh ID token. Null if the refresh token is expired or revoked. */
export function refreshTokens(
  endpoint: CognitoEndpoint,
  refreshToken: string,
  fetchFn: FetchFn = fetch,
): Promise<TokenSet | null> {
  return postToken(endpoint, { grant_type: "refresh_token", refresh_token: refreshToken }, fetchFn);
}

/** Best effort: tells Cognito to invalidate the refresh token (logout). */
export async function revokeRefreshToken(
  endpoint: CognitoEndpoint,
  refreshToken: string,
  fetchFn: FetchFn = fetch,
): Promise<void> {
  try {
    await fetchFn(`${endpoint.domain}/oauth2/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: endpoint.clientId, token: refreshToken }),
      cache: "no-store",
      signal: AbortSignal.timeout(COGNITO_TIMEOUT_MS),
    });
  } catch (error) {
    // The cookies are cleared either way, but the refresh token stays valid at Cognito.
    reportError(error, { label: "[auth] refresh token revoke request failed" });
  }
}

export type ResolvedSession = {
  session: Session | null;
  /** Set when the ID token was refreshed: the cookie should be rewritten. */
  refreshed?: TokenSet;
  /** True when the stored tokens are useless and the cookies should be dropped. */
  clear?: boolean;
};

/**
 * ID token valid -> use it. Otherwise, with a refresh token, get a fresh ID
 * token (and verify that one too). Never returns a session from an unverified token.
 */
export async function resolveSession(
  tokens: { idToken?: string; refreshToken?: string },
  deps: { verifier: IdTokenVerifier; endpoint: CognitoEndpoint; fetchFn?: FetchFn },
): Promise<ResolvedSession> {
  if (tokens.idToken) {
    const session = await verifyIdToken(tokens.idToken, deps.verifier);
    if (session) return { session };
  }
  if (!tokens.refreshToken) return { session: null, clear: Boolean(tokens.idToken) };

  let refreshed: TokenSet | null;
  try {
    refreshed = await refreshTokens(deps.endpoint, tokens.refreshToken, deps.fetchFn);
  } catch (error) {
    // Network trouble or a Cognito outage: signed out for this request, but keep the cookies.
    reportError(error, { label: "[auth] token refresh failed (Cognito outage or network)" });
    return { session: null };
  }
  const session = refreshed ? await verifyIdToken(refreshed.idToken, deps.verifier) : null;
  if (!refreshed || !session) return { session: null, clear: true };
  return { session, refreshed };
}
