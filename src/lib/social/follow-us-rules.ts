/** What the home page's "Follow us!" strip shows, decided by how many posts there are and the stage. */

/** Fewer visible posts than this is too few to make a moving row. */
export const MIN_STRIP_POSTS = 4;
/** Labelled stand-in tiles shown outside production when there are no posts, so the layout can be reviewed. */
export const PLACEHOLDER_COUNT = 8;

export type FollowUsMode = "strip" | "placeholders" | "link-only";

export function followUsMode(postCount: number, production: boolean): FollowUsMode {
  if (postCount >= MIN_STRIP_POSTS) return "strip";
  if (postCount === 0 && !production) return "placeholders";
  return "link-only";
}
