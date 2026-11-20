import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { MAX_TOKEN_AGE_SECONDS, MIN_FILL_SECONDS } from "./constants";

// The time-to-submit check. The page carries a token "<issued-at ms>.<hmac>" in a hidden field.
// A person needs more than a few seconds to write a message; a bot posting straight to the action
// does not. The token is stateless (nothing is stored) and is not secret: it only proves the issue
// time was set by this server. It is NOT single-use, so replaying one is possible; the rate limits
// are what stop volume.

/** A key for this one purpose, derived from the existing secret so it can't be used for anything else. */
function tokenKey(): Buffer {
  return createHmac("sha256", env().PASSWORD_RESET_SECRET).update("contact-form-token-v1").digest();
}

function sign(issuedAt: string): string {
  return createHmac("sha256", tokenKey()).update(issuedAt).digest("hex");
}

export function issueFormToken(now: number = Date.now()): string {
  const issuedAt = String(now);
  return `${issuedAt}.${sign(issuedAt)}`;
}

export type TokenCheck = "ok" | "too_fast" | "invalid" | "expired";

export function checkFormToken(
  token: unknown,
  now: number = Date.now(),
  minSeconds: number = MIN_FILL_SECONDS,
): TokenCheck {
  if (typeof token !== "string" || token.length > 100) return "invalid";
  const match = /^(\d{10,16})\.([0-9a-f]{64})$/.exec(token);
  if (!match) return "invalid";
  const expected = Buffer.from(sign(match[1]), "hex");
  const given = Buffer.from(match[2], "hex");
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return "invalid";

  const ageSeconds = (now - Number(match[1])) / 1000;
  if (ageSeconds < 0) return "invalid";
  if (ageSeconds < minSeconds) return "too_fast";
  if (ageSeconds > MAX_TOKEN_AGE_SECONDS) return "expired";
  return "ok";
}
