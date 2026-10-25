/** "pat.smith@example.com" -> "p***@example.com". Enough for the buyer to recognise, useless to anyone else. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "***";
  return `${email[0]}***${email.slice(at)}`;
}

/**
 * The success page URL carries only a session id, so anyone holding the link could read the buyer's
 * address. Show it in full only to the browser that started this checkout (its pending-checkout
 * cookie matches); everyone else, and the buyer after the cookie is cleared, sees it masked.
 */
export function emailForDisplay(
  email: string | null | undefined,
  sessionId: string,
  pendingSessionId: string | null,
): string | null {
  if (!email) return null;
  return pendingSessionId === sessionId ? email : maskEmail(email);
}
