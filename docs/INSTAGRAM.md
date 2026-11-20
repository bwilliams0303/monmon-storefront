# Instagram posts on the homepage

The homepage shows the newest 12 posts from **@wearmonmon**. The site does not embed Instagram. Once a day
it asks Instagram for the newest 12 posts, copies each new picture into our own image storage (400 and 800
pixel WebP, under `social/` in the images bucket) and keeps the list in the database. Nothing third-party,
no monthly fee. The admin page is `/admin/instagram`: connection status, a "Refresh now" button, and a Hide/Show
switch for every post.

## How it works

- `InstagramSync` is its own Lambda (`infra/cron.ts`), scheduled at 14:00 UTC every day. Code:
  `src/jobs/instagram-sync.ts` (handler), `src/lib/social/instagram-sync.ts` (the sync).
- Uses the token from Meta's **"API setup with Unified login"** (a system-user token, starts with `EAA`) on
  `graph.facebook.com`, reading `/<version>/17841431219826890/media` (17841431219826890 is @wearmonmon's
  Instagram account id, `INSTAGRAM_ACCOUNT_ID` in `src/lib/social/instagram-sync.ts`). Older
  "Instagram Login" tokens (start with `IG`) still work on `graph.instagram.com`; the code tells them apart
  by their first letters. Videos and Reels use their thumbnail; a multi-photo post uses its first picture.
- Pictures are downloaded only over https from `*.cdninstagram.com` and `*.fbcdn.net`, up to 20 MB each.
- A post that leaves the newest 12 is deleted from the database and from storage. A post you hid stays hidden
  on every sync.
- The token lives **encrypted** in the database (`instagram_auth`, AES-256-GCM, key derived from
  `PASSWORD_RESET_SECRET`). A system-user token never expires, so nothing renews it. (An older Instagram Login
  token is renewed by the sync once it is more than 7 days old, inside its 60-day life.)
- A sync problem never crashes anything. It is saved in the database and shown in red on the admin page. The
  posts already on the site stay.

## One-time setup (the owner)

Done for @wearmonmon on 2026-11-19 (Meta app "Mon Mon Site", managed by the "Mon Mon | Matching Family
Pajamas" business portfolio). Meta changes these screens often; this is how it went then.

1. @wearmonmon is a Professional account (it shows in Meta Business Suite, which only accepts those).
2. At <https://developers.facebook.com/apps/>, create an app with the Instagram use case. Under **Use cases →
   Customize**, pick **API setup with Unified login** (not "Facebook login", which is legacy). Link the
   business portfolio when asked.
3. Step 1 on that page, **Create new configuration**, then **Create from template** (a system-user token
   that never expires). Leave Redirect URL and Login URL empty.
4. **App roles → Roles → Add People → Instagram Tester → wearmonmon**, then accept the invite as @wearmonmon
   at <https://www.instagram.com/accounts/manage_access/> (Tester Invites tab).
5. Back on the Unified login page, step 2: **Add account** (sign in as @wearmonmon), then **Generate token**.
   Skip webhooks and App Review (only needed for apps used by other businesses).
6. Put the token where the site reads it, yourself (never in chat or a committed file):
   - your laptop: `INSTAGRAM_ACCESS_TOKEN=<token>` in `.env.local`, then restart the dev server;
   - a deployed stage: `npx sst secret set InstagramAccessToken <token> --stage staging` (or `production`),
     then deploy that stage.
7. Open `/admin/instagram` and press **Refresh now**. After that the daily job keeps everything fresh.

The same token works for every stage: it belongs to the account, not to a stage.

Until the secret is set, the secret holds the placeholder `not-set`, and the admin page says
"Not connected".

## If the token dies

A system-user token does not expire by itself, but it dies if the app is removed from the account, the
Instagram account is taken out of the business portfolio, or Meta revokes it. Then the admin page shows a red
box saying the token is no longer valid, and no new posts arrive. The old posts stay on the site.

Fix: generate a new token (step 5) and set it again (step 6), deploy, press **Refresh now**. A newly set secret always replaces
the stored token.

To check a stage quickly: `/admin/instagram` shows "Token saved on" and "Last sync".

## For developers

- Secret names: SST `InstagramAccessToken`, environment/SSM name `INSTAGRAM_ACCESS_TOKEN`. It is in
  `WEB_SECRETS` (the admin's Refresh now runs the sync on the web server) and `INSTAGRAM_SECRETS` (the Lambda).
- `src/lib/social/queries.ts` has `getVisibleSocialPosts(limit = 12)` for the homepage.
- Meta changes this API now and then. If a sync starts failing with a message that is not about the token,
  check the Instagram Platform changelog.
