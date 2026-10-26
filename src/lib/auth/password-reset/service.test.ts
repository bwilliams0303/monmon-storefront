import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emailHash } from "@/lib/monitoring";
import { eq, like } from "drizzle-orm";
import { CONCURRENT_TEST_TIMEOUT_MS, createTestDb, databaseUrl, tag } from "@/lib/catalog/test-db";
import { passwordResetCodes, type Db } from "@/lib/db";
import type { EmailMessage } from "@/lib/email";
import { hashCode } from "./code";
import { PasswordPolicyError, type ResetIdentityProvider, type ResetUser } from "./cognito";
import {
  CODE_TTL_MINUTES,
  COOLDOWN_SECONDS,
  MAX_ATTEMPTS,
  MAX_CODES_PER_HOUR,
  requestPasswordReset,
  resetPassword,
} from "./service";

const secret = "test-password-reset-secret-0123456789";
const GOOD_PASSWORD = "Str0ng!password";

// Commits real rows (the service takes a Db, not a transaction), so every address carries the
// run tag and its rows are deleted again in afterAll.
describe.skipIf(!databaseUrl)("password reset service (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const run = tag();
  let counter = 0;
  const newEmail = () => `reset-${++counter}-${run}@example.test`;

  afterAll(async () => {
    await testDb.delete(passwordResetCodes).where(like(passwordResetCodes.email, `%-${run}@example.test`));
    await pool.end();
  });

  let clock = new Date("2030-01-01T12:00:00Z");
  const advance = (seconds: number) => {
    clock = new Date(clock.getTime() + seconds * 1000);
  };
  let sent: EmailMessage[] = [];
  let directory = new Map<string, ResetUser[]>();
  const setPassword = vi.fn<ResetIdentityProvider["setPassword"]>();
  const signOutEverywhere = vi.fn<ResetIdentityProvider["signOutEverywhere"]>();

  const cognito: ResetIdentityProvider = {
    findUsersByEmail: async (email) => directory.get(email) ?? [],
    setPassword: (username, password) => setPassword(username, password),
    signOutEverywhere: (username) => signOutEverywhere(username),
  };
  const deps = () => ({
    db,
    cognito,
    secret,
    now: () => clock,
    sendEmail: async (message: EmailMessage) => {
      sent.push(message);
    },
  });

  beforeEach(() => {
    clock = new Date("2030-01-01T12:00:00Z");
    sent = [];
    directory = new Map();
    setPassword.mockReset().mockResolvedValue(undefined);
    signOutEverywhere.mockReset().mockResolvedValue(undefined);
  });

  const nativeUser = (email: string) => directory.set(email, [{ username: `uuid-${email}`, native: true }]);
  const rows = (email: string) => testDb.select().from(passwordResetCodes).where(eq(passwordResetCodes.email, email));
  const lastCode = () => {
    const match = sent.at(-1)?.text.match(/\b(\d{8})\b/);
    if (!match) throw new Error("no code was emailed");
    return match[1];
  };
  const reset = (email: string, code: string, password = GOOD_PASSWORD) =>
    resetPassword(deps(), { email, code, password });

  describe("requesting a code", () => {
    it("looks the same for a password user, a Google-only user and an unknown address", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
      const [native, google, unknown] = [newEmail(), newEmail(), newEmail()];
      nativeUser(native);
      directory.set(google, [{ username: "Google_1", native: false }]);

      const results = await Promise.all(
        [native, google, unknown].map((email) => requestPasswordReset(deps(), { email })),
      );
      expect(results).toEqual([undefined, undefined, undefined]);

      // Different emails go out, but nothing the caller sees differs.
      expect(sent.map((m) => m.to).sort()).toEqual([google, native].sort());
      expect(sent.find((m) => m.to === native)?.subject).toMatch(/reset code/i);
      expect(sent.find((m) => m.to === google)?.text).toMatch(/Google/);
      expect(sent.find((m) => m.to === google)?.text).not.toMatch(/\b\d{8}\b/);
      expect(await rows(unknown)).toHaveLength(0);
    });

    it("stores only an HMAC of the code, valid for 15 minutes", async () => {
      const email = newEmail();
      nativeUser(email);
      await requestPasswordReset(deps(), { email });

      const code = lastCode();
      expect(code).toMatch(/^\d{8}$/);
      const [row] = await rows(email);
      expect(row.codeHash).toBe(hashCode(secret, email, code));
      expect(JSON.stringify(row)).not.toContain(code);
      expect(row.expiresAt.getTime() - clock.getTime()).toBe(CODE_TTL_MINUTES * 60 * 1000);
      expect(row.attempts).toBe(0);
      expect(row.usedAt).toBeNull();
    });

    it("looks the address up as typed when it is stored with capitals", async () => {
      const typed = `Mixed.${newEmail()}`;
      directory.set(typed, [{ username: "uuid-mixed", native: true }]);
      await requestPasswordReset(deps(), { email: typed });
      expect(sent).toHaveLength(1);
      expect(sent[0].to).toBe(typed);
      expect(await rows(typed.toLowerCase())).toHaveLength(1);
    });

    it("enforces a cooldown between sends", async () => {
      const email = newEmail();
      nativeUser(email);
      await requestPasswordReset(deps(), { email });
      advance(COOLDOWN_SECONDS - 1);
      await requestPasswordReset(deps(), { email });
      expect(sent).toHaveLength(1);

      advance(2);
      await requestPasswordReset(deps(), { email });
      expect(sent).toHaveLength(2);
    });

    it("sends at most 3 codes per address per hour, then again once the hour has passed", async () => {
      const email = newEmail();
      nativeUser(email);
      for (let i = 0; i < MAX_CODES_PER_HOUR + 2; i++) {
        await requestPasswordReset(deps(), { email });
        advance(COOLDOWN_SECONDS + 1);
      }
      expect(sent).toHaveLength(MAX_CODES_PER_HOUR);

      advance(60 * 60);
      await requestPasswordReset(deps(), { email });
      expect(sent).toHaveLength(MAX_CODES_PER_HOUR + 1);
    });

    it("applies the same limits to Google notices", async () => {
      const email = newEmail();
      directory.set(email, [{ username: "Google_2", native: false }]);
      await requestPasswordReset(deps(), { email });
      await requestPasswordReset(deps(), { email });
      expect(sent).toHaveLength(1);
    });

    it("does not let parallel requests get past the limits", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
      const email = newEmail();
      nativeUser(email);
      await Promise.all(Array.from({ length: 6 }, () => requestPasswordReset(deps(), { email })));
      expect(sent).toHaveLength(1);
      expect(await rows(email)).toHaveLength(1);
    });

    it("keeps an earlier code valid when a new one is requested, so a stranger cannot kill it", async () => {
      const email = newEmail();
      nativeUser(email);
      await requestPasswordReset(deps(), { email });
      const first = lastCode();
      advance(COOLDOWN_SECONDS + 1);
      await requestPasswordReset(deps(), { email });
      const second = lastCode();
      expect(second).not.toBe(first);

      expect(await reset(email, first)).toEqual({ ok: true });
      expect(setPassword).toHaveBeenCalledTimes(1);
      // A successful reset retires the sibling code too.
      expect(await reset(email, second)).toEqual({ ok: false, reason: "invalid_code" });
      expect(setPassword).toHaveBeenCalledTimes(1);
    });

    it("keeps guess odds low: guesses per address times codes per hour stay at the old 15", () => {
      expect(MAX_ATTEMPTS * MAX_CODES_PER_HOUR).toBeLessThanOrEqual(15);
    });
  });

  describe("resetting the password", () => {
    async function issue() {
      const email = newEmail();
      nativeUser(email);
      await requestPasswordReset(deps(), { email });
      return { email, code: lastCode() };
    }
    const wrongCode = (code: string) => (code === "00000000" ? "00000001" : "00000000");

    it("sets the password, signs everyone out and marks the code used", async () => {
      const { email, code } = await issue();
      expect(await reset(email, code)).toEqual({ ok: true });
      expect(setPassword).toHaveBeenCalledExactlyOnceWith(`uuid-${email}`, GOOD_PASSWORD);
      expect(signOutEverywhere).toHaveBeenCalledExactlyOnceWith(`uuid-${email}`);
      const [row] = await rows(email);
      expect(row.usedAt).not.toBeNull();
    });

    it("works once only", async () => {
      const { email, code } = await issue();
      expect(await reset(email, code)).toEqual({ ok: true });
      expect(await reset(email, code)).toEqual({ ok: false, reason: "invalid_code" });
      expect(setPassword).toHaveBeenCalledTimes(1);
    });

    it("logs password_reset_failed with a hashed email for a wrong code, and nothing for a good one", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        const { email, code } = await issue();
        expect(await reset(email, code)).toEqual({ ok: true });
        expect(warn).not.toHaveBeenCalled();

        expect(await reset(email, wrongCode(code))).toEqual({ ok: false, reason: "invalid_code" });
        expect(warn).toHaveBeenCalledTimes(1);
        const line = String(warn.mock.calls[0][0]);
        expect(line).not.toContain(email);
        expect(line).not.toContain(code);
        expect(JSON.parse(line)).toEqual({
          level: "warn",
          event: "password_reset_failed",
          reason: "invalid_code",
          emailHash: emailHash(email),
        });
      } finally {
        warn.mockRestore();
      }
    });

    it("does not let parallel submissions both succeed", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
      const { email, code } = await issue();
      const results = await Promise.all(Array.from({ length: 5 }, () => reset(email, code)));
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(setPassword).toHaveBeenCalledTimes(1);
    });

    it("rejects an expired code", async () => {
      const { email, code } = await issue();
      advance(CODE_TTL_MINUTES * 60 + 1);
      expect(await reset(email, code)).toEqual({ ok: false, reason: "invalid_code" });
      expect(setPassword).not.toHaveBeenCalled();
    });

    it("still accepts the code just before it expires", async () => {
      const { email, code } = await issue();
      advance(CODE_TTL_MINUTES * 60 - 1);
      expect(await reset(email, code)).toEqual({ ok: true });
    });

    it("locks the address after 5 wrong guesses, even for the right code", async () => {
      const { email, code } = await issue();
      for (let i = 0; i < MAX_ATTEMPTS; i++) {
        expect(await reset(email, wrongCode(code))).toEqual({ ok: false, reason: "invalid_code" });
      }
      expect((await rows(email))[0].attempts).toBe(MAX_ATTEMPTS);
      expect(await reset(email, code)).toEqual({ ok: false, reason: "invalid_code" });
      expect(setPassword).not.toHaveBeenCalled();
      expect((await rows(email))[0].attempts).toBe(MAX_ATTEMPTS);
    });

    it("shares the 5 wrong guesses across all of an address's live codes", async () => {
      const email = newEmail();
      nativeUser(email);
      await requestPasswordReset(deps(), { email });
      const first = lastCode();
      advance(COOLDOWN_SECONDS + 1);
      await requestPasswordReset(deps(), { email });
      const second = lastCode();

      // Someone who can only guess burns the shared budget...
      for (let i = 0; i < MAX_ATTEMPTS; i++) await reset(email, wrongCode(first + second));
      // ...so neither code works any more (brute force stays capped at 5 guesses in total).
      expect(await reset(email, first)).toEqual({ ok: false, reason: "invalid_code" });
      expect(await reset(email, second)).toEqual({ ok: false, reason: "invalid_code" });
      expect(setPassword).not.toHaveBeenCalled();
      const total = (await rows(email)).reduce((sum, row) => sum + row.attempts, 0);
      expect(total).toBe(MAX_ATTEMPTS);
    });

    it("lifts the lock once the locked codes expire, with a fresh budget for a new code", async () => {
      const { email, code } = await issue();
      for (let i = 0; i < MAX_ATTEMPTS; i++) await reset(email, wrongCode(code));
      expect(await reset(email, code)).toEqual({ ok: false, reason: "invalid_code" });

      advance(CODE_TTL_MINUTES * 60 + 1);
      await requestPasswordReset(deps(), { email });
      expect(await reset(email, lastCode())).toEqual({ ok: true });
    });

    it("does not count guesses when the address has no live code", async () => {
      const email = newEmail();
      for (let i = 0; i < 10; i++) await reset(email, "12345678");
      nativeUser(email);
      await requestPasswordReset(deps(), { email });
      expect(await reset(email, lastCode())).toEqual({ ok: true });
    });

    it("counts parallel guesses atomically", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
      const { email, code } = await issue();
      await Promise.all(Array.from({ length: 12 }, () => reset(email, wrongCode(code))));
      expect((await rows(email))[0].attempts).toBe(MAX_ATTEMPTS);
    });

    it("gives the same answer for wrong, expired, used, locked and unknown", async () => {
      const wrong = await issue();
      const expired = await issue();
      advance(CODE_TTL_MINUTES * 60 + 1);
      const used = await issue();
      await reset(used.email, used.code);
      const unknownEmail = newEmail();

      const answers = [
        await reset(wrong.email, wrongCode(wrong.code)),
        await reset(expired.email, expired.code),
        await reset(used.email, used.code),
        await reset(unknownEmail, "12345678"),
      ];
      for (const answer of answers) expect(answer).toEqual({ ok: false, reason: "invalid_code" });
    });

    it("does not accept one address's code for another", async () => {
      const a = await issue();
      const b = await issue();
      expect(await reset(b.email, a.code)).toEqual({ ok: false, reason: "invalid_code" });
      expect(setPassword).not.toHaveBeenCalled();
    });

    it("never resets for a Google notice", async () => {
      const email = newEmail();
      directory.set(email, [{ username: "Google_3", native: false }]);
      await requestPasswordReset(deps(), { email });
      expect(await reset(email, "00000000")).toEqual({ ok: false, reason: "invalid_code" });
      expect(setPassword).not.toHaveBeenCalled();
    });

    it("reports a password-policy rejection, keeps the code usable and does not burn an attempt", async () => {
      const { email, code } = await issue();
      setPassword.mockRejectedValueOnce(new PasswordPolicyError());
      expect(await reset(email, code, "weakweakweak")).toEqual({ ok: false, reason: "password_policy" });

      const [row] = await rows(email);
      expect(row.usedAt).toBeNull();
      expect(row.attempts).toBe(0);
      expect(signOutEverywhere).not.toHaveBeenCalled();

      expect(await reset(email, code)).toEqual({ ok: true });
    });

    it("leaves the code unused when Cognito fails", async () => {
      const { email, code } = await issue();
      vi.spyOn(console, "error").mockImplementation(() => {});
      setPassword.mockRejectedValueOnce(new Error("AccessDenied"));
      expect(await reset(email, code)).toEqual({ ok: false, reason: "unavailable" });
      const [row] = await rows(email);
      expect(row.usedAt).toBeNull();
      expect(signOutEverywhere).not.toHaveBeenCalled();
      expect(await reset(email, code)).toEqual({ ok: true });
    });

    it("still succeeds when revoking old sessions fails", async () => {
      const { email, code } = await issue();
      vi.spyOn(console, "error").mockImplementation(() => {});
      signOutEverywhere.mockRejectedValueOnce(new Error("throttled"));
      expect(await reset(email, code)).toEqual({ ok: true });
      expect((await rows(email))[0].usedAt).not.toBeNull();
    });
  });
});
