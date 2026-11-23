// Reusable (`promo`) codes normally need a signed-in account and work once per account. The codes
// listed here are sitewide sale codes the owner wants every visitor to be able to use, so a guest
// may use them too (owner, 2026-11-22: BLACK35 for Black Friday). A guest has no account to count
// uses against, so for guests these codes are not limited to one use; signed-in customers keep the
// once-per-account rule. No database or server-only imports.

const GUEST_PROMO_CODES: readonly string[] = ["BLACK35"];

/** True when a guest (not signed in) may use this reusable code. Case-insensitive. */
export function isGuestPromoCode(code: string): boolean {
  return GUEST_PROMO_CODES.includes(code.toUpperCase());
}
