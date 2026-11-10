import { z } from "zod";
import { reportError } from "@/lib/monitoring";
import { codeChallenge, randomToken, safeEqual } from "./pkce";
import { safeReturnTo } from "./return-to";
import {
  exchangeCode,
  verifyIdToken,
  type CognitoEndpoint,
  type IdTokenVerifier,
  type TokenSet,
} from "./tokens";
import type { Session } from "./session";

/** What we remember between sending the browser to Cognito and getting it back. */
export const authTxSchema = z.object({
  state: z.string().min(16),
  verifier: z.string().min(43),
  returnTo: z.string(),
  /** "google" skips the Cognito chooser and goes straight to Google. */
  provider: z.enum(["google"]).optional(),
  /** Set once we retried after Cognito's first-link hiccup (see completeLogin). */
  retried: z.boolean().optional(),
});
export type AuthTx = z.infer<typeof authTxSchema>;

export type AuthConfig = CognitoEndpoint & {
  redirectUri: string;
  logoutUri: string;
};

export function newAuthTx(input: {
  returnTo?: unknown;
  provider?: unknown;
  retried?: boolean;
}): AuthTx {
  return {
    state: randomToken(),
    verifier: randomToken(),
    returnTo: safeReturnTo(input.returnTo, "/account"),
    provider: input.provider === "google" ? "google" : undefined,
    retried: input.retried || undefined,
  };
}

/** The Cognito managed login URL (authorization code flow + PKCE S256). */
export function buildAuthorizeUrl(config: AuthConfig, tx: AuthTx): string {
  const url = new URL(`${config.domain}/oauth2/authorize`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", config.redirectUri);
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", tx.state);
  url.searchParams.set("code_challenge", codeChallenge(tx.verifier));
  url.searchParams.set("code_challenge_method", "S256");
  if (tx.provider === "google") url.searchParams.set("identity_provider", "Google");
  return url.toString();
}

export function buildLogoutUrl(config: AuthConfig): string {
  const url = new URL(`${config.domain}/logout`);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("logout_uri", config.logoutUri);
  return url.toString();
}

const callbackQuerySchema = z.object({
  code: z.string().min(1).max(2048).optional(),
  state: z.string().min(1).max(512).optional(),
  error: z.string().max(256).optional(),
  error_description: z.string().max(1024).optional(),
});

export type CallbackResult =
  | { kind: "success"; session: Session; tokens: TokenSet; returnTo: string }
  /** Start the login again with this new transaction. */
  | { kind: "retry"; tx: AuthTx }
  | { kind: "error"; reason: string };

/**
 * Finishes the login: checks `state` against the cookie, exchanges the code
 * (with the PKCE verifier) and verifies the ID token. Does no I/O besides the
 * token exchange; the route handler owns cookies, the database and redirects.
 */
export async function completeLogin(
  rawQuery: Record<string, string | undefined>,
  tx: AuthTx | null,
  deps: {
    config: AuthConfig;
    verifier: IdTokenVerifier;
    fetchFn?: typeof fetch;
  },
): Promise<CallbackResult> {
  if (!tx) return { kind: "error", reason: "missing_login_state" };

  const query = callbackQuerySchema.safeParse(rawQuery);
  if (!query.success) return { kind: "error", reason: "bad_request" };
  const { code, state, error, error_description: description } = query.data;

  if (error) {
    // Cognito's first Google sign-in right after an account was linked in the
    // pre-signup trigger can fail once with this message (it may omit `state`
    // on errors); a second attempt works. Retrying only restarts our own
    // redirect, it never accepts anything from the response.
    const stateOk = !state || safeEqual(state, tx.state);
    if (stateOk && !tx.retried && /already found an entry for username/i.test(description ?? "")) {
      return { kind: "retry", tx: newAuthTx({ ...tx, retried: true }) };
    }
    return { kind: "error", reason: "provider_error" };
  }

  // Check state before acting on the code.
  if (!state || !safeEqual(state, tx.state)) return { kind: "error", reason: "state_mismatch" };
  if (!code) return { kind: "error", reason: "bad_request" };

  let tokens: TokenSet | null;
  try {
    tokens = await exchangeCode(
      deps.config,
      { code, verifier: tx.verifier, redirectUri: deps.config.redirectUri },
      deps.fetchFn,
    );
  } catch (error) {
    // exchangeCode returns null when Cognito rejects the code; it throws only for a Cognito 5xx or a network failure.
    reportError(error, { label: "[auth] Cognito token exchange failed during sign-in" });
    tokens = null;
  }
  if (!tokens) return { kind: "error", reason: "token_exchange_failed" };

  const session = await verifyIdToken(tokens.idToken, deps.verifier);
  if (!session) return { kind: "error", reason: "invalid_token" };

  return { kind: "success", session, tokens, returnTo: safeReturnTo(tx.returnTo, "/account") };
}
