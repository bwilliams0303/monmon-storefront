# Klaviyo (newsletter)

Klaviyo is the **only** place the email list is kept. The site no longer stores subscribers in Neon.

## What sends what

| Where | What happens | Source recorded in Klaviyo |
|---|---|---|
| Footer "Join the list" form (`src/lib/newsletter/actions.ts`) | subscribe | `Website footer` |
| The same form on `/about` | subscribe | `About page` |
| A new customer account (`subscribeNewAccount`, `src/lib/newsletter/account.ts`); admins are skipped | subscribe | `Account sign-up` |
| `/admin/subscribers` "Remove someone from the newsletter" | unsubscribe | (none) |

The client is `src/lib/newsletter/klaviyo.ts` (plain `fetch`, 5 second timeout, API revision `2026-10-15`).
Subscribe uses "Bulk Subscribe Profiles" with `consent: "SUBSCRIBED"` for marketing email; unsubscribe uses
"Bulk Unsubscribe Profiles" (`UNSUBSCRIBED`). Klaviyo answers `202` for both.

The visitor always sees success once the address is valid and the rate limit passes. They never see a Klaviyo error.

## Settings

| Name | Kind | Where | Value |
|---|---|---|---|
| `KLAVIYO_PRIVATE_KEY` | secret | SST secret `KlaviyoPrivateKey` (`infra/secrets.ts`), passed to the web and cron functions | a Klaviyo private API key (`pk_...`) with scopes `lists:write`, `profiles:write`, `subscriptions:write` |
| `KLAVIYO_LIST_ID` | plain | `infra/newsletter.ts` | production `TRuLpg`; every other stage (staging, dev) `Ym3pgi` (the testing list) |

**Before the next deploy** the owner must set the secret on each stage, or `sst deploy` fails with SST's
"secret KlaviyoPrivateKey is not set" error:

```
npx sst secret set KlaviyoPrivateKey <key> --stage staging
npx sst secret set KlaviyoPrivateKey <key> --stage production
```

(Use the same key for both if the owner only has one; the list id decides which list receives people.)

Locally, put `KLAVIYO_PRIVATE_KEY=pk_...` and `KLAVIYO_LIST_ID=Ym3pgi` in `.env.local` (type it yourself; never paste it
into chat). If either is missing, newsletter calls are only logged (`[newsletter] (not sent: ...)`) and succeed.
The Playwright server blanks the key on purpose so tests never create real subscribers.

## The retry queue

If Klaviyo times out, answers 429 or any 5xx, the request is saved in the `klaviyo_outbox` table
(id, email, action, source, attempts, last_error, next_attempt_at, created_at). The scheduled job (every 15 minutes)
(`src/jobs/expire-holds.ts`, `runMinuteJob`) retries due rows, waiting 1, 2, 4, 8, 16, 32 minutes, then 1 hour
between tries (a try happens at the first run after the wait, so in practice at least 15 minutes apart). A row is **deleted when Klaviyo accepts it**. After 10 failed tries the row is kept and
reported once (`reportError`, status only, no address) and left alone. Any other 4xx (a permanent
refusal) is reported once and not retried. `/admin/subscribers` shows "N signups waiting to be sent to
Klaviyo" while the table is not empty. To look at stuck rows:

```
select id, action, source, attempts, last_error, created_at from klaviyo_outbox order by id;
```

## Old table

`newsletter_signups` is no longer read or written. It was **not** dropped, so a deploy stays compatible
with the code still running. It can be dropped in a later release, after exporting any rows worth keeping
(import them into Klaviyo first: Lists > the list > Add profiles).

## How to test

- `npm test` covers the request body shape, retryable versus permanent errors, backoff, the queue and the admin action.
- Locally, run the site with no key and join the list: the terminal prints `[newsletter] (not sent...)`.
- Real check against the testing list: set the key and `KLAVIYO_LIST_ID=Ym3pgi` in `.env.local`, restart the dev server,
  join with `qa+something@wearmonmon.com`, then look at the testing list in Klaviyo (profiles can take a minute to show).
  Remove the address with `/admin/subscribers`.
- To see the queue work, set a wrong key (Klaviyo answers 401, a permanent refusal) or block the network, and watch `klaviyo_outbox`.
  Run `npm run job:run` to run the scheduled job once.

## Before the first campaign

Klaviyo adds the unsubscribe link and the footer postal address itself. Still to do (also in `docs/LAUNCH_CHECKLIST.md`):
set up the Klaviyo sending domain (DNS records in Route 53), put the mailbox address in Klaviyo's footer settings,
and set the secret on each stage. When a customer asks to delete their account, also remove them on `/admin/subscribers`.
