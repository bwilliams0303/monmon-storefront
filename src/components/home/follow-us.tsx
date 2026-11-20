import { NewTabNote } from "@/components/new-tab-note";
import { followUsMode, PLACEHOLDER_COUNT } from "@/lib/social/follow-us-rules";
import { getVisibleSocialPosts } from "@/lib/social/queries";
import { isIndexable } from "@/lib/stage";
import { FollowUsStrip, type FollowTile } from "./follow-us-strip";

const INSTAGRAM_URL = "https://www.instagram.com/wearmonmon/";
const POSTS_SHOWN = 12;

/**
 * "Follow us!" on Warm White, before the email sign-up: a link to the Instagram account and, from
 * four posts up, a slow row of the latest posts as upright photo prints (FollowUsStrip). With fewer
 * posts only the heading and the link show; outside production with no posts at all, eight labelled
 * placeholder tiles stand in so the layout can be reviewed (rules in follow-us-rules.ts).
 */
export async function FollowUs() {
  // The strip is a bonus: a database hiccup must not take the home page down.
  const posts = await getVisibleSocialPosts(POSTS_SHOWN).catch(() => []);
  const mode = followUsMode(posts.length, isIndexable());

  const tiles: FollowTile[] =
    mode === "strip"
      ? posts.map((post, i) => ({
          key: `post-${i}`,
          post: { href: post.permalink, url400: post.url400, url800: post.url800, width: post.width, height: post.height },
        }))
      : mode === "placeholders"
        ? Array.from({ length: PLACEHOLDER_COUNT }, (_, i) => ({ key: `placeholder-${i}`, post: null }))
        : [];

  return (
    <section aria-labelledby="follow-heading" className="overflow-x-clip border-t border-line bg-warm-white py-16 sm:py-24">
      <div className="container-page flex flex-wrap items-center justify-between gap-x-8 gap-y-2">
        <div>
          <h2
            id="follow-heading"
            className="heading-serif text-[clamp(2.5rem,1.4rem+3.6vw,4.5rem)] leading-[1] tracking-[-0.01em]"
          >
            Follow us!
          </h2>
          <a
            href={INSTAGRAM_URL}
            target="_blank"
            rel="noopener"
            className="mt-2 inline-flex min-h-11 items-center text-lead text-olive underline decoration-1 underline-offset-[6px] hover:decoration-2"
          >
            @wearmonmon on Instagram
            <NewTabNote />
          </a>
        </div>
      </div>
      {tiles.length > 0 ? <FollowUsStrip tiles={tiles} /> : null}
    </section>
  );
}
