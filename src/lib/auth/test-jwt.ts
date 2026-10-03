// Helpers for the auth tests (not imported by app code): a throwaway RSA key,
// a matching JWKS, and signed Cognito-style tokens. No network involved.
import { createSign, generateKeyPairSync } from "node:crypto";
import { createIdTokenVerifier } from "./tokens";

export const TEST_POOL_ID = "us-west-2_TESTPOOL";
export const TEST_CLIENT_ID = "test-client-id";
export const TEST_ISSUER = `https://cognito-idp.us-west-2.amazonaws.com/${TEST_POOL_ID}`;

const KID = "test-key-1";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
// A different key, to produce tokens whose signature does not match the JWKS.
const other = generateKeyPairSync("rsa", { modulusLength: 2048 });

const b64url = (value: string | Buffer) => Buffer.from(value).toString("base64url");

export const testJwks = {
  keys: [
    {
      ...publicKey.export({ format: "jwk" }),
      kid: KID,
      alg: "RS256",
      use: "sig",
    },
  ],
};

export type TokenOptions = {
  claims?: Record<string, unknown>;
  expiresInSeconds?: number;
  signWithWrongKey?: boolean;
};

/** A signed Cognito ID token. Override claims (or set a claim to undefined to drop it). */
export function signIdToken(options: TokenOptions = {}): string {
  const now = Math.floor(Date.now() / 1000);
  const claims: Record<string, unknown> = {
    sub: "11111111-2222-3333-4444-555555555555",
    iss: TEST_ISSUER,
    aud: TEST_CLIENT_ID,
    token_use: "id",
    auth_time: now,
    iat: now,
    exp: now + (options.expiresInSeconds ?? 3600),
    email: "pat@example.com",
    email_verified: true,
    "cognito:username": "11111111-2222-3333-4444-555555555555",
    ...options.claims,
  };
  const header = { alg: "RS256", typ: "JWT", kid: KID };
  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  const key = options.signWithWrongKey ? other.privateKey : privateKey;
  const signature = createSign("RSA-SHA256").update(signingInput).sign(key);
  return `${signingInput}.${b64url(signature)}`;
}

/** The app's real verifier configuration, with the test JWKS preloaded (no network). */
export function testVerifier() {
  const verifier = createIdTokenVerifier({ userPoolId: TEST_POOL_ID, clientId: TEST_CLIENT_ID });
  verifier.cacheJwks(testJwks as never);
  return verifier;
}
