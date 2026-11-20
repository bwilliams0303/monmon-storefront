import "server-only";
import { desc, eq } from "drizzle-orm";
import { getDb, instagramAuth, socialPosts, type Db } from "@/lib/db";

export const INSTAGRAM_ALT = "Instagram post from Mon Mon";

export type SocialPost = {
  url400: string;
  url800: string;
  width: number;
  height: number;
  permalink: string;
  alt: string;
};

/** The posts the homepage shows: not hidden, newest first. */
export async function getVisibleSocialPosts(limit = 12, db: Db = getDb()): Promise<SocialPost[]> {
  const rows = await db
    .select({
      url400: socialPosts.url400,
      url800: socialPosts.url800,
      width: socialPosts.width,
      height: socialPosts.height,
      permalink: socialPosts.permalink,
    })
    .from(socialPosts)
    .where(eq(socialPosts.hidden, false))
    .orderBy(desc(socialPosts.postedAt))
    .limit(limit);
  return rows.map((row) => ({ ...row, alt: INSTAGRAM_ALT }));
}

/** Every stored post, hidden ones too, newest first (the admin page). */
export async function listAllSocialPosts(db: Db = getDb()) {
  return db.select().from(socialPosts).orderBy(desc(socialPosts.postedAt));
}

/** What the admin page says about the connection. Never includes the token. */
export async function getInstagramStatus(db: Db = getDb()) {
  const [row] = await db
    .select({
      refreshedAt: instagramAuth.refreshedAt,
      lastSyncAt: instagramAuth.lastSyncAt,
      lastError: instagramAuth.lastError,
    })
    .from(instagramAuth)
    .where(eq(instagramAuth.id, 1));
  return row ?? null;
}
