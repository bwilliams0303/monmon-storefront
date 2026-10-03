// Plain constants shared with src/proxy.ts (no server-only imports here).

/** The Cognito ID token (httpOnly). Its cookie expires with the token. */
export const ID_TOKEN_COOKIE = "mm_id";
/** The Cognito refresh token (httpOnly, 30 days; matches the app client setting). */
export const REFRESH_TOKEN_COOKIE = "mm_refresh";
/** Short-lived login state: state, PKCE verifier and the return path. */
export const AUTH_TX_COOKIE = "mm_auth_tx";

export const REFRESH_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
export const AUTH_TX_MAX_AGE_SECONDS = 10 * 60;

export const ADMIN_GROUP = "admin";
