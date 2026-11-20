import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/admin/catalog/action-form";
import { cardClass, linkClass } from "@/components/admin/catalog/styles";
import { refreshInstagramAction, setPostHiddenAction } from "@/lib/admin/instagram/actions";
import { requireAdmin } from "@/lib/auth/dal";
import { getInstagramStatus, listAllSocialPosts } from "@/lib/social/queries";

export const metadata: Metadata = { title: "Instagram" };

const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "America/Denver" });
const dateTimeFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Denver",
});

export default async function AdminInstagramPage() {
  await requireAdmin("/admin/instagram");
  const [status, posts] = await Promise.all([getInstagramStatus(), listAllSocialPosts()]);

  return (
    <div className="max-w-5xl space-y-8">
      <div>
        <h1 className="heading-serif text-3xl">Instagram</h1>
        <p className="mt-2 max-w-2xl text-stone">
          The newest posts from @wearmonmon show on the homepage. The site copies them once a day, early in the
          morning. Hide a post here if you don&apos;t want it on the site.
        </p>
      </div>

      <section aria-labelledby="connection-heading" className={cardClass}>
        <h2 id="connection-heading" className="text-lg font-medium text-moss">
          Connection
        </h2>
        {status ? (
          <div className="mt-2 space-y-1 text-sm text-moss">
            <p className="font-medium text-green-800">Connected</p>
            <p className="text-stone">
              {/* System-user tokens never expire; older Instagram Login tokens renew themselves weekly. */}
              Token saved on {dateFormat.format(status.refreshedAt)}. Nobody needs to renew it by hand.
            </p>
            <p className="text-stone">
              {status.lastSyncAt ? `Last sync: ${dateTimeFormat.format(status.lastSyncAt)}.` : "No sync has run yet."}
            </p>
          </div>
        ) : (
          <div className="mt-2 space-y-2 text-sm text-stone">
            <p className="font-medium text-red-800">Not connected: set the InstagramAccessToken secret</p>
            <ol className="list-decimal space-y-1 pl-5">
              <li>Switch @wearmonmon to a free Professional account in the Instagram app.</li>
              <li>Make a Meta developer app and generate a long-lived access token for the account.</li>
              <li>
                The site owner runs <code className="rounded bg-oat px-1">npx sst secret set InstagramAccessToken &lt;token&gt;</code>{" "}
                for the stage, then deploys.
              </li>
              <li>Press &ldquo;Refresh now&rdquo; below.</li>
            </ol>
            <p>The full steps, with links, are in docs/INSTAGRAM.md in the project.</p>
          </div>
        )}
        {status?.lastError ? (
          <div role="alert" className="mt-3 rounded-md border border-red-700 bg-red-50 p-3 text-sm text-red-900">
            <p className="font-medium">The last sync had a problem.</p>
            <p className="mt-1">{status.lastError}</p>
            <p className="mt-1">
              If it says the token is no longer valid, make a new token in the Meta developer app and set the
              InstagramAccessToken secret again. The posts already on the site stay until then.
            </p>
          </div>
        ) : null}
        <ActionForm action={refreshInstagramAction} className="mt-4">
          <SubmitButton pendingLabel="Refreshing... this can take up to a minute">Refresh now</SubmitButton>
        </ActionForm>
      </section>

      <section aria-labelledby="posts-heading" className="space-y-4">
        <h2 id="posts-heading" className="text-lg font-medium text-moss">
          Posts ({posts.length})
        </h2>
        {posts.length === 0 ? (
          <p className="text-stone">
            No posts yet.{" "}
            {status ? "Press “Refresh now” to copy them from Instagram." : "They appear here once Instagram is connected."}
          </p>
        ) : (
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {posts.map((post) => (
              <li key={post.id} className={`${cardClass} flex flex-col gap-3 p-3`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- already-resized WebP from our own storage */}
                <img
                  src={post.url400}
                  alt="Instagram post from Mon Mon"
                  width={400}
                  height={Math.round((400 * post.height) / post.width)}
                  className={`aspect-square w-full rounded object-cover ${post.hidden ? "opacity-40" : ""}`}
                />
                <div className="flex items-center justify-between gap-2 text-xs text-stone">
                  <span>{dateFormat.format(post.postedAt)}</span>
                  <span className={post.hidden ? "font-medium text-red-800" : "font-medium text-green-800"}>
                    {post.hidden ? "Hidden" : "Showing"}
                  </span>
                </div>
                <ActionForm action={setPostHiddenAction} quiet>
                  <input type="hidden" name="id" value={post.id} />
                  <input type="hidden" name="hidden" value={post.hidden ? "false" : "true"} />
                  <SubmitButton variant="secondary" pendingLabel="Saving..." className="w-full rounded-md border border-line bg-cream px-3 py-2 text-sm font-medium text-moss hover:bg-oat focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-olive disabled:opacity-60">
                    {post.hidden ? "Show on site" : "Hide from site"}
                  </SubmitButton>
                </ActionForm>
                <a href={post.permalink} target="_blank" rel="noreferrer" className={`${linkClass} text-xs`}>
                  View on Instagram
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
