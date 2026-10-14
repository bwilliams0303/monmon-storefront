import "server-only";
import { cookies } from "next/headers";
import {
  AUTH_TX_COOKIE,
  AUTH_TX_MAX_AGE_SECONDS,
  ID_TOKEN_COOKIE,
  REFRESH_COOKIE_MAX_AGE_SECONDS,
  REFRESH_TOKEN_COOKIE,
} from "./constants";
import { authTxSchema, type AuthTx } from "./login";
import type { TokenSet } from "./tokens";

/** httpOnly (no script access), Secure in production, sameSite lax (sent on the return from Cognito). */
function baseOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
  };
}

/** Route handlers and server actions only (cookies cannot be written while rendering). */
export async function writeSessionCookies(tokens: TokenSet): Promise<void> {
  const store = await cookies();
  store.set(ID_TOKEN_COOKIE, tokens.idToken, { ...baseOptions(), maxAge: tokens.expiresInSeconds });
  if (tokens.refreshToken) {
    store.set(REFRESH_TOKEN_COOKIE, tokens.refreshToken, {
      ...baseOptions(),
      maxAge: REFRESH_COOKIE_MAX_AGE_SECONDS,
    });
  }
}

export async function clearSessionCookies(): Promise<void> {
  const store = await cookies();
  store.delete(ID_TOKEN_COOKIE);
  store.delete(REFRESH_TOKEN_COOKIE);
}

export async function readTokenCookies(): Promise<{ idToken?: string; refreshToken?: string }> {
  const store = await cookies();
  return {
    idToken: store.get(ID_TOKEN_COOKIE)?.value,
    refreshToken: store.get(REFRESH_TOKEN_COOKIE)?.value,
  };
}

export async function writeAuthTx(tx: AuthTx): Promise<void> {
  const store = await cookies();
  store.set(AUTH_TX_COOKIE, JSON.stringify(tx), {
    ...baseOptions(),
    path: "/auth",
    maxAge: AUTH_TX_MAX_AGE_SECONDS,
  });
}

/** Reads and validates the login transaction cookie. Null if absent or malformed. */
export async function readAuthTx(): Promise<AuthTx | null> {
  const raw = (await cookies()).get(AUTH_TX_COOKIE)?.value;
  if (!raw) return null;
  try {
    const parsed = authTxSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function clearAuthTx(): Promise<void> {
  (await cookies()).set(AUTH_TX_COOKIE, "", { ...baseOptions(), path: "/auth", maxAge: 0 });
}
