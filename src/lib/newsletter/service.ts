import "server-only";
import { count, desc } from "drizzle-orm";
import { newsletterSignups, type Db } from "@/lib/db";

export type Signup = { id: number; email: string; source: string | null; createdAt: Date };

/** Stores an address. A repeat sign-up is silently ignored, so callers can't tell who is already on the list. */
export async function addSignup(db: Db, input: { email: string; source?: string | null }): Promise<void> {
  await db
    .insert(newsletterSignups)
    .values({ email: input.email, source: input.source ?? null })
    .onConflictDoNothing({ target: newsletterSignups.email });
}

/** Newest first. */
export async function listSignups(db: Db): Promise<Signup[]> {
  return db
    .select({
      id: newsletterSignups.id,
      email: newsletterSignups.email,
      source: newsletterSignups.source,
      createdAt: newsletterSignups.createdAt,
    })
    .from(newsletterSignups)
    .orderBy(desc(newsletterSignups.createdAt), desc(newsletterSignups.id));
}

export async function countSignups(db: Db): Promise<number> {
  const [row] = await db.select({ n: count() }).from(newsletterSignups);
  return row.n;
}
