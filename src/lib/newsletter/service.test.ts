import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, databaseUrl, tag } from "@/lib/catalog/test-db";
import { newsletterSignups, type Db } from "@/lib/db";
import { addSignup, countSignups, listSignups } from "./service";

// Commits real rows, then deletes the ones this run made (addresses carry a run tag).
describe.skipIf(!databaseUrl)("newsletter service (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const run = tag();
  const used: string[] = [];
  const address = (name: string) => {
    const email = `${name}-${run}@example.invalid`;
    used.push(email);
    return email;
  };

  afterAll(async () => {
    for (const email of used) await db.delete(newsletterSignups).where(eq(newsletterSignups.email, email));
    await pool.end();
  });

  it("stores an address with its source and lists it", async () => {
    const email = address("first");
    await addSignup(db, { email, source: "/shop" });
    const row = (await listSignups(db)).find((r) => r.email === email);
    expect(row).toMatchObject({ email, source: "/shop" });
    expect(row?.createdAt).toBeInstanceOf(Date);
  });

  it("stores a null source when none is given", async () => {
    const email = address("nosource");
    await addSignup(db, { email });
    expect((await listSignups(db)).find((r) => r.email === email)?.source).toBeNull();
  });

  it("ignores a repeat address without an error and keeps the first row", async () => {
    const email = address("repeat");
    await addSignup(db, { email, source: "/" });
    await addSignup(db, { email, source: "/other" });
    const matches = (await listSignups(db)).filter((r) => r.email === email);
    expect(matches).toHaveLength(1);
    expect(matches[0].source).toBe("/");
  });

  it("lists newest first and counts", async () => {
    const before = await countSignups(db);
    const older = address("older");
    const newer = address("newer");
    await addSignup(db, { email: older });
    await addSignup(db, { email: newer });
    expect(await countSignups(db)).toBe(before + 2);
    const emails = (await listSignups(db)).map((r) => r.email);
    expect(emails.indexOf(newer)).toBeLessThan(emails.indexOf(older));
  });
});
