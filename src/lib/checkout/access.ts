import { authConfig } from "@/lib/auth/config";
import { isAdminSession, type Session } from "@/lib/auth/session";
import { isStoreClosed } from "@/lib/stage";

/**
 * May this visitor start a checkout? Everyone when the store is open. While it is closed, only
 * admins (the same rule as requireAdmin: Google sign-in, verified ADMIN_EMAILS email and the
 * Cognito admin group), so the owner can test a real purchase before launch. Never redirects or
 * 404s: callers show their own "not open yet" message to everyone else.
 */
export function checkoutAllowedFor(session: Session | null): boolean {
  if (!isStoreClosed()) return true;
  return session !== null && isAdminSession(session, authConfig().adminEmails);
}
