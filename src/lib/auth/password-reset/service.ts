import { and, count, desc, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { passwordResetCodes, type Db } from "@/lib/db";
import type { SendEmail } from "@/lib/email";
import { passwordResetCodeEmail, passwordResetGoogleEmail } from "@/lib/email/templates";
import { logSecurityEvent, reportError } from "@/lib/monitoring";
import { codeMatches, generateCode, hashCode } from "./code";
import { PasswordPolicyError, type ResetIdentityProvider, type ResetUser } from "./cognito";

export const CODE_TTL_MINUTES = 15;
/**
 * Wrong guesses allowed per address across ALL of its live codes (not per code). A guess can
 * match any live code, so it succeeds with probability at most (live codes) / 10^8. With at most
 * MAX_CODES_PER_HOUR codes issued per hour, an hour allows roughly MAX_CODES_PER_HOUR *
 * MAX_ATTEMPTS = 15 guesses against about one live code at a time (or 5 against three): at most
 * ~1.5e-7 chance per address per hour, the same as the old 5 attempts on each of 3 codes.
 */
export const MAX_ATTEMPTS = 5;
export const MAX_CODES_PER_HOUR = 3;
export const COOLDOWN_SECONDS = 60;

export type ResetDeps = {
  db: Db;
  cognito: ResetIdentityProvider;
  sendEmail: SendEmail;
  /** Keys the code HMAC (PASSWORD_RESET_SECRET, which also keys other hashes; see src/lib/env.ts). */
  secret: string;
  now?: () => Date;
};

const clock = (deps: ResetDeps) => (deps.now ?? (() => new Date()))();

/** Cognito's email filter is exact, so also try the address as typed (it may be stored with capitals). */
async function findUsers(deps: ResetDeps, typedEmail: string): Promise<ResetUser[]> {
  for (const candidate of new Set([typedEmail.toLowerCase(), typedEmail])) {
    const users = await deps.cognito.findUsersByEmail(candidate);
    if (users.length > 0) return users;
  }
  return [];
}

/**
 * Sends a reset code to a password user, or a "sign in with Google" notice to a Google-only
 * user, or nothing when there is no such user or the rate limit is hit. Never tells the caller
 * which of those happened: the caller shows the same message either way.
 */
export async function requestPasswordReset(deps: ResetDeps, input: { email: string }): Promise<void> {
  const typedEmail = input.email.trim();
  const email = typedEmail.toLowerCase();

  const users = await findUsers(deps, typedEmail);
  if (users.length === 0) return;
  const native = users.some((user) => user.native);

  const now = clock(deps);
  const code = native ? generateCode() : null;

  const issued = await deps.db.transaction(async (tx) => {
    // Serialises concurrent requests for the same address so the limits below cannot be raced.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`password-reset:${email}`}))`);

    const hourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    const [{ recent }] = await tx
      .select({ recent: count() })
      .from(passwordResetCodes)
      .where(and(eq(passwordResetCodes.email, email), gt(passwordResetCodes.createdAt, hourAgo)));
    if (recent >= MAX_CODES_PER_HOUR) return false;

    const cooldownStart = new Date(now.getTime() - COOLDOWN_SECONDS * 1000);
    const [last] = await tx
      .select({ id: passwordResetCodes.id })
      .from(passwordResetCodes)
      .where(and(eq(passwordResetCodes.email, email), gt(passwordResetCodes.createdAt, cooldownStart)))
      .limit(1);
    if (last) return false;

    if (code) {
      // Older unexpired codes stay valid: otherwise anyone could kill the code the real owner
      // just received by requesting another one. The hourly cap above bounds how many are live.
      await tx.insert(passwordResetCodes).values({
        email,
        codeHash: hashCode(deps.secret, email, code),
        expiresAt: new Date(now.getTime() + CODE_TTL_MINUTES * 60 * 1000),
        createdAt: now,
      });
    } else {
      // Google notice: a row with a blank hash (never matches) so the limits apply to it too.
      await tx
        .insert(passwordResetCodes)
        .values({ email, codeHash: "", expiresAt: now, usedAt: now, createdAt: now });
    }
    return true;
  });
  if (!issued) return;

  await deps.sendEmail(
    code
      ? passwordResetCodeEmail({ to: typedEmail, code, expiresInMinutes: CODE_TTL_MINUTES })
      : passwordResetGoogleEmail({ to: typedEmail }),
  );
}

export type ResetResult =
  | { ok: true }
  /** Wrong, expired, used or locked-out code: deliberately one reason. */
  | { ok: false; reason: "invalid_code" }
  | { ok: false; reason: "password_policy" }
  | { ok: false; reason: "unavailable" };

/** Puts back a claimed code when Cognito could not set the password. */
async function release(deps: ResetDeps, id: number) {
  await deps.db.update(passwordResetCodes).set({ usedAt: null }).where(eq(passwordResetCodes.id, id));
}

/**
 * Checks the submitted code against every live code for the address and claims the one that
 * matches (single use). A wrong guess is charged to the newest live code, and the address is
 * locked while its live codes together hold MAX_ATTEMPTS wrong guesses, so the budget is per
 * address, not per code. The lock lasts only as long as those codes live (15 minutes).
 * Returns the claimed code's id, or null for every kind of failure.
 */
async function claimCode(deps: ResetDeps, email: string, submitted: string, now: Date) {
  const table = passwordResetCodes;
  return deps.db.transaction(async (tx) => {
    // Same lock as issuing, so parallel guesses are counted one at a time and cannot overshoot.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`password-reset:${email}`}))`);

    const live = await tx
      .select({ id: table.id, codeHash: table.codeHash, attempts: table.attempts })
      .from(table)
      .where(and(eq(table.email, email), isNull(table.usedAt), gt(table.expiresAt, now), ne(table.codeHash, "")))
      .orderBy(desc(table.createdAt), desc(table.id));
    if (live.length === 0) return null;
    if (live.reduce((total, row) => total + row.attempts, 0) >= MAX_ATTEMPTS) return null;

    // Compare against every code (no early exit) so timing does not reveal which one matched.
    const matches = live.map((row) => codeMatches(deps.secret, email, submitted, row.codeHash));
    const hit = live.find((_, index) => matches[index]);
    if (!hit) {
      await tx
        .update(table)
        .set({ attempts: sql`${table.attempts} + 1` })
        .where(eq(table.id, live[0].id));
      return null;
    }
    await tx.update(table).set({ usedAt: now }).where(eq(table.id, hit.id));
    return hit.id;
  });
}

export async function resetPassword(
  deps: ResetDeps,
  input: { email: string; code: string; password: string },
): Promise<ResetResult> {
  const typedEmail = input.email.trim();
  const email = typedEmail.toLowerCase();
  const now = clock(deps);

  const claimedId = await claimCode(deps, email, input.code, now);
  if (claimedId === null) {
    // Covers wrong, expired, used and locked-out codes alike; the email is logged only as a hash.
    logSecurityEvent({ event: "password_reset_failed", reason: "invalid_code", email });
    return { ok: false, reason: "invalid_code" };
  }

  let username: string;
  try {
    const user = (await findUsers(deps, typedEmail)).find((candidate) => candidate.native);
    if (!user) {
      await release(deps, claimedId);
      return { ok: false, reason: "unavailable" };
    }
    username = user.username;
    await deps.cognito.setPassword(username, input.password);
  } catch (error) {
    await release(deps, claimedId);
    if (error instanceof PasswordPolicyError) return { ok: false, reason: "password_policy" };
    reportError(error, { label: "[password-reset] could not set the password" });
    return { ok: false, reason: "unavailable" };
  }

  // The password is already changed; failing to revoke old sessions or other codes must not undo that.
  try {
    await deps.cognito.signOutEverywhere(username);
  } catch (error) {
    reportError(error, { label: "[password-reset] could not sign out existing sessions" });
  }
  try {
    // No other live code for this address may be used afterwards.
    await deps.db
      .update(passwordResetCodes)
      .set({ usedAt: now })
      .where(and(eq(passwordResetCodes.email, email), isNull(passwordResetCodes.usedAt)));
  } catch (error) {
    reportError(error, { label: "[password-reset] could not retire the other codes" });
  }
  return { ok: true };
}
