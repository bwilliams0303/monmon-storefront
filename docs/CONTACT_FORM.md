# Contact form

The public form at `/contact`. There is no ticket system, admin page or database table for messages: the owner handles support in Gmail.

## How it works

1. A customer opens `/contact` (other pages link to `/contact`, `/contact?order=MM-1497` and `/contact?topic=account`; invalid query values are dropped, never echoed).
2. They fill in email, topic, subject and message (name, order number and up to 3 photos are optional) and press Send.
3. The server emails the **support inbox** (`SUPPORT_INBOX_EMAIL`) with **Reply-To set to the customer**, so Reply in Gmail answers them.
4. Only after that succeeds, the customer gets a confirmation ("We got your message", reply within 3-5 business days). It never repeats their subject, message or name, and never mentions the support address.
5. The page shows a success panel.

The support address lives only in the server's environment. It is not in any page, script or email the customer sees, so bots can't scrape it.

Code: `src/app/contact/page.tsx`, `src/components/contact/`, `src/lib/support/` (flow in `submit.ts`, wrapped by `actions.ts`), `src/lib/email/support.ts` (the two emails), `src/lib/email/index.ts` (Reply-To override and attachments).

Next.js server actions already refuse cross-site posts: they compare the `Origin` header with the `Host` / `X-Forwarded-Host` and abort on a mismatch (see the Next.js docs, "Server Actions", "Allowed origins"). A request with no `Origin` header at all is let through with a warning, which is why the other layers below exist.

## The layers, in order

| # | Layer | What it does |
|---|---|---|
| 1 | Honeypot | Hidden field `website`. If filled: fake success, nothing sent, security event `contact_honeypot`. |
| 2 | Time to submit | The page carries a signed token (an HMAC of the issue time, key derived from `PASSWORD_RESET_SECRET`). Younger than 3 s: "That was quick!" and a fresh token (event `contact_too_fast`). Missing, forged or older than 24 h: "Please try again" and a fresh token. Stateless, not single-use. |
| 3 | Validation | Zod / allow-lists, per-field errors. Subject is stripped of CR/LF and control characters (it goes into an email header). Photos: max 3, 4 MB in total, magic bytes checked (JPEG/PNG/WebP, declared type ignored), filename sanitised and its extension forced to the real type. |
| 4 | Rate limits | Per IP, then (after the CAPTCHA) per email and site-wide. See below. |
| 5 | CAPTCHA | Off unless Turnstile is configured. A failed one does not use the email or site-wide budget. |
| 6 | Spam heuristic | More than 3 links in the message, or any link in the subject or name: the staff email still goes out, prefixed `[Possible spam]`, but **no confirmation** is sent, so the form can't deliver links to third parties. |
| 7 | Send | Staff email first. If it fails: generic error, form values kept, error reported (no message body, only a hash of the address), no confirmation. If only the confirmation fails: logged, still success. |

Order differs slightly from the original brief: the CAPTCHA runs before the per-email and site-wide counters, so a bot that fails the CAPTCHA can't use up a real customer's per-email budget or the site-wide ceiling.

Security events (`contact_honeypot`, `contact_too_fast`, `contact_bad_token`, `captcha_failed`, `captcha_unavailable`, plus the limiter's `rate_limited`) are JSON warning lines picked up by the existing CloudWatch pattern in `infra/alert-patterns.ts`. They contain hashes only, never message text, names or full addresses.

## Environment variables

| Variable | Where | Meaning |
|---|---|---|
| `SUPPORT_INBOX_EMAIL` | `infra/web.ts` (set to `support@example.com` for both deployed stages); `.env.local` locally | Where messages go. Server-only. Required on staging/production: if missing the form returns the generic error and reports it (it never pretends to succeed). Locally it falls back to `support@example.invalid` and dev email is only logged. |
| `CONTACT_LIMIT_PER_IP` | optional | `count/minutes`, default `5/60` |
| `CONTACT_LIMIT_PER_EMAIL` | optional | default `3/720` (3 per 12 h) |
| `CONTACT_LIMIT_GLOBAL` | optional | default `60/60` |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | optional | Turn on the CAPTCHA (both required). |

`PASSWORD_RESET_SECRET` is reused (with its own purpose string) for the token and the rate-limit hashes; it must differ per stage already.

## Local testing

Start the site, open `/contact`, wait 3 seconds, send. In development (and in `next start` without a deployed `APP_STAGE`) the email adapter only logs: the dev server terminal shows the staff and confirmation emails (attachments as a count and byte sizes only). To see rate limits, send 6 times; clear with `delete from rate_limit_hits;`.

Tests: `npm test` (`src/lib/support/*.test.ts`, `src/lib/email/*.test.ts`, `src/app/contact/page.test.ts`) and `npm run test:e2e -- e2e/contact.spec.ts`.

## Deployment notes

- SES production access exists, and `support@example.com` exists as a mailbox/alias. The staff email is sent *from* `orders@wearmonmon.com` *to* `support@`, with Reply-To the customer.
- **Who the receipt comes from:** the customer's confirmation is sent as "Mon Mon Support <no-reply@wearmonmon.com>" (the `from` override on `EmailMessage`, always on the same domain as `SES_FROM_EMAIL`), with Reply-To `no-reply@` too. `no-reply@` isn't a mailbox, so a reply bounces, and Google rejects unknown recipients during delivery, so nothing piles up. The owner answers customers from Gmail using a "Send mail as" alias (`help@example.com`, see `docs/LAUNCH_CHECKLIST.md`), so the intake address (`support@`) is never shown to anyone, including bots that submit the form to harvest it.
- No migration: the existing `rate_limit_hits` table is used.
- The form uses the site's existing 4.5 MB server-action and proxy body limit (`UPLOAD_BODY_LIMIT`, `next.config.ts`). Lambda rejects bodies over 6 MB after base64 adds a third, so the server accepts at most 4 MB of photos and the browser shrinks them (longest side 2000 px, JPEG about 0.85, EXIF/GPS dropped) to about 3.5 MB in total. A 2000 px JPEG is usually under 1 MB, so three photos fit comfortably.
- Manual test on staging: see `docs/LAUNCH_CHECKLIST.md`.

## Tuning the rate limits

Set the optional variable for the stage in `infra/web.ts` `environment` (or any host env) as `count/minutes`, e.g. `CONTACT_LIMIT_PER_IP: "10/60"`, then deploy. The window can be at most 1440 minutes (the limiter keeps rows for 24 h). A value that doesn't parse is ignored with one log line and the default is used. Defaults and reasoning: `src/lib/rate-limit/limits.ts`. A blocked customer sees how long to wait.

## Turning on Turnstile later

1. Cloudflare dashboard (free plan): Turnstile, Add widget, hostname `wearmonmon.com` (and `staging.wearmonmon.com`), mode Managed. Copy the site key and secret key.
2. Give them to the site as `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`. The secret should be an SST secret (`sst secret set`, added to `infra/secrets.ts`) passed in `infra/web.ts` `environment`; the site key can be a plain string. They must be in the `environment` block because the CSP is built at **build** time from the same two variables.
3. Deploy. The CSP then allows `https://challenges.cloudflare.com` in `script-src` and `frame-src` (and only then; with the keys unset the CSP is unchanged). The page shows the widget and the server verifies the token with Cloudflare's siteverify (4 s timeout).
4. If Cloudflare can't be reached, or our secret is rejected, the form **fails open** (message goes through, `captcha_unavailable` is logged). A missing or invalid token shows an error and the widget refreshes for another try.

## Privacy

Nothing is stored. Messages and photos exist only in the emails. Rate-limit rows hold an HMAC of the IP / email (no raw values) and are swept after 24 h. Logs hold short hashes only.

## Limitations

- The form token is not single-use; a script can replay one for 24 h (rate limits cover volume).
- Someone can type a victim's address into the form: they get at most 3 plain confirmations per 12 h (which echo nothing the sender wrote), and that address is also blocked from sending more during that time.
- Photos are limited by Lambda's body size; very large phones photos are shrunk heavily. HEIC works only where the browser converts it (iPhone Safari does when the file picker is limited to JPEG/PNG/WebP).
- No-JavaScript visitors can still send text (the form posts as a normal form), but photos are not shrunk.
- No ticket history: replies and follow-ups live in Gmail.
- IP limits rely on the CloudFront-supplied client IP (`getClientIp`); behind a shared NAT several customers share the 5/hour budget.
