import "server-only";
import { cookies } from "next/headers";
import { z } from "zod";

/** Holds the id of the Checkout Session this browser started (httpOnly). */
export const PENDING_CHECKOUT_COOKIE = "pending_checkout";
export const PENDING_MAX_AGE_SECONDS = 2 * 60 * 60;

/** Checkout Session ids are `cs_test_...` / `cs_live_...`. Validate before using one anywhere. */
const sessionIdSchema = z.string().regex(/^cs_(test|live)_[A-Za-z0-9]{10,200}$/);

export function parseSessionId(value: unknown): string | null {
  const result = sessionIdSchema.safeParse(value);
  return result.success ? result.data : null;
}

export async function readPendingSessionId(): Promise<string | null> {
  const store = await cookies();
  return parseSessionId(store.get(PENDING_CHECKOUT_COOKIE)?.value);
}

/** Server Actions and Route Handlers only. */
export async function writePendingSessionId(sessionId: string): Promise<void> {
  const store = await cookies();
  store.set(PENDING_CHECKOUT_COOKIE, sessionId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: PENDING_MAX_AGE_SECONDS,
  });
}

/** Server Actions and Route Handlers only. */
export async function clearPendingSessionId(): Promise<void> {
  const store = await cookies();
  store.delete(PENDING_CHECKOUT_COOKIE);
}
