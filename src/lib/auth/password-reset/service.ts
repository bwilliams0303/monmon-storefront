import { and, count, desc, eq, gt, isNull, lt, ne, sql } from "drizzle-orm";
import { passwordResetCodes, type Db } from "@/lib/db";
import type { SendEmail } from "@/lib/email";
import { passwordResetCodeEmail, passwordResetGoogleEmail } from "@/lib/email/templates";
import { codeMatches, generateCode, hashCode } from "./code";
import { PasswordPolicyError, type ResetIdentityProvider, type ResetUser } from "./cognito";

export const CODE_TTL_MINUTES = 15;
export const MAX_ATTEMPTS = 5;
export const MAX_CODES_PER_HOUR = 3;
export const COOLDOWN_SECONDS = 60;

export type ResetDeps = {
  db: Db;
  cognito: ResetIdentityProvider;
  sendEmail: SendEmail;
  /** Keys the code HMAC (PASSWORD_RESET_SECRET). */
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
      // A new code replaces any older unused one.
      await tx
        .update(passwordResetCodes)
        .set({ usedAt: now })
        .where(and(eq(passwordResetCodes.email, email), isNull(passwordResetCodes.usedAt)));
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

/** Puts back a claimed code (and the attempt it cost) when Cognito could not set the password. */
async function release(deps: ResetDeps, id: number) {
  await deps.db
    .update(passwordResetCodes)
    .set({ usedAt: null, attempts: sql`greatest(${passwordResetCodes.attempts} - 1, 0)` })
    .where(eq(passwordResetCodes.id, id));
}

export async function resetPassword(
  deps: ResetDeps,
  input: { email: string; code: string; password: string },
): Promise<ResetResult> {
  const typedEmail = input.email.trim();
  const email = typedEmail.toLowerCase();
  const now = clock(deps);
  const table = passwordResetCodes;

  // One atomic statement spends an attempt on the newest live code, so parallel guesses
  // cannot get past MAX_ATTEMPTS.
  const [row] = await deps.db
    .update(table)
    .set({ attempts: sql`${table.attempts} + 1` })
    .where(
      and(
        eq(
          table.id,
          deps.db
            .select({ id: table.id })
            .from(table)
            .where(
              and(
                eq(table.email, email),
                isNull(table.usedAt),
                gt(table.expiresAt, now),
                lt(table.attempts, MAX_ATTEMPTS),
                ne(table.codeHash, ""),
              ),
            )
            .orderBy(desc(table.createdAt), desc(table.id))
            .limit(1),
        ),
        isNull(table.usedAt),
        lt(table.attempts, MAX_ATTEMPTS),
      ),
    )
    .returning({ id: table.id, codeHash: table.codeHash });
  if (!row) return { ok: false, reason: "invalid_code" };
  if (!codeMatches(deps.secret, email, input.code, row.codeHash)) return { ok: false, reason: "invalid_code" };

  // Single use: claim the code before touching Cognito so two requests cannot both win.
  const [claimed] = await deps.db
    .update(table)
    .set({ usedAt: now })
    .where(and(eq(table.id, row.id), isNull(table.usedAt)))
    .returning({ id: table.id });
  if (!claimed) return { ok: false, reason: "invalid_code" };

  let username: string;
  try {
    const user = (await findUsers(deps, typedEmail)).find((candidate) => candidate.native);
    if (!user) {
      await release(deps, row.id);
      return { ok: false, reason: "unavailable" };
    }
    username = user.username;
    await deps.cognito.setPassword(username, input.password);
  } catch (error) {
    await release(deps, row.id);
    if (error instanceof PasswordPolicyError) return { ok: false, reason: "password_policy" };
    console.error("[password-reset] could not set the password", error);
    return { ok: false, reason: "unavailable" };
  }

  // The password is already changed; failing to revoke old sessions must not undo that.
  try {
    await deps.cognito.signOutEverywhere(username);
  } catch (error) {
    console.error("[password-reset] could not sign out existing sessions", error);
  }
  return { ok: true };
}
