# Instagram posts on the homepage

The homepage shows the newest 12 posts from **@wearmonmon**. The site does not embed Instagram. Once a day
it asks Instagram for the newest 12 posts, copies each new picture into our own image storage (400 and 800
pixel WebP, under `social/` in the images bucket) and keeps the list in the database. Nothing third-party,
no monthly fee. The admin page is `/admin/instagram`: connection status, a "Refresh now" button, and a Hide/Show
switch for every post.

## How it works

- `InstagramSync` is its own Lambda (`infra/cron.ts`), scheduled at 14:00 UTC every day. Code:
  `src/jobs/instagram-sync.ts` (handler), `src/lib/social/instagram-sync.ts` (the sync).
- Uses "Instagram API with Instagram Login" (`graph.instagram.com`). Videos and Reels use their thumbnail;
  a multi-photo post uses its first picture.
- Pictures are downloaded only over https from `*.cdninstagram.com` and `*.fbcdn.net`, up to 20 MB each.
- A post that leaves the newest 12 is deleted from the database and from storage. A post you hid stays hidden
  on every sync.
- The long-lived token lives **encrypted** in the database (`instagram_auth`, AES-256-GCM, key derived from
  `PASSWORD_RESET_SECRET`). The sync renews it once it is more than 7 days old (Instagram tokens last 60 days),
  so after setup nobody renews it by hand.
- A sync problem never crashes anything. It is saved in the database and shown in red on the admin page. The
  posts already on the site stay.

## One-time setup (the owner)

1. In the Instagram app, switch @wearmonmon to a free **Professional account** (Settings, then Account type
   and tools, then Switch to professional account; "Creator" or "Business" both work).
2. Go to <https://developers.facebook.com/apps/> and create an app. Pick the **Business** type (or "Other",
   then Business) and add the product **Instagram**, using **API setup with Instagram login**.
   Meta's guide: <https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login>
3. In the app's Instagram setup, **Add account**, and sign in as @wearmonmon. Only reading posts is needed
   (the `instagram_business_basic` permission). While the app stays in development mode, an account added as
   a tester of your own app works without app review.
4. Press **Generate token** next to the account and copy the token. It is a long-lived token (60 days).
   Token guide: <https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/business-login>
5. Set it on the stage yourself (never paste it into chat or a file in the repo):

   ```
   npx sst secret set InstagramAccessToken <token> --stage staging
   ```

6. Deploy that stage, then open `/admin/instagram` and press **Refresh now**. After that the daily job keeps
   everything fresh. Use `--stage production` the same way at launch.

Until the secret is set, the secret holds the placeholder `not-set`, and the admin page says
"Not connected".

## If the token dies

A token dies if nobody could renew it for 60 days (the daily job was off for two months), or if the Instagram
password is changed, the app is removed from the account, or Meta revokes it. Then the admin page shows a red
box saying the token is no longer valid, and no new posts arrive. The old posts stay on the site.

Fix: do steps 4 and 5 again with a new token, deploy, press **Refresh now**. A newly set secret always replaces
the stored token.

To check a stage quickly: `/admin/instagram` shows "Token renewed on" and "Last sync".

## For developers

- Secret names: SST `InstagramAccessToken`, environment/SSM name `INSTAGRAM_ACCESS_TOKEN`. It is in
  `WEB_SECRETS` (the admin's Refresh now runs the sync on the web server) and `INSTAGRAM_SECRETS` (the Lambda).
- `src/lib/social/queries.ts` has `getVisibleSocialPosts(limit = 12)` for the homepage.
- Meta changes this API now and then. If a sync starts failing with a message that is not about the token,
  check the Instagram Platform changelog.
