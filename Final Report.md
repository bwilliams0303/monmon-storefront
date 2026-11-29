# Final Report: Mon Mon storefront

Bryson Williams · [wearmonmon.com](https://wearmonmon.com) · source in this repository

## Project summary

MonMonWeb is the complete online store for Mon Mon, the small family clothing business my wife and I run: storefront, cart, checkout, customer accounts, order emails, returns, and the admin we use every day to manage inventory and ship orders. I built it from scratch on Next.js, Postgres, Stripe and AWS instead of renting a hosted store platform, and it has been live and taking real orders since November 2026.

## Why this project is interesting to me

It is our own storefront, and we own every part of it.

- **Full control over product and pricing.** How a product is shown, how variants and sizes work, when a sale starts, what a discount code can and can't do, and what shipping costs are all decisions we make in our own code and our own admin. Nothing is limited by what a platform's plan or theme allows.
- **Not beholden to Shopify.** There is no monthly platform fee, no paid app for each missing feature, and no risk that a platform changes its pricing, its rules or its checkout underneath us. The only outside services are the ones I chose for jobs I shouldn't build myself: Stripe for payments and tax, Shippo for shipping labels, and AWS for hosting.
- **Complete control over our workflow.** The admin is built around how we really pack and ship. My wife does most of the fulfilment and isn't technical, so the screens do exactly what she needs: select a batch of orders, buy the labels, and print labels, packing slips and a pick list together. When our process changes, the software changes with it.
- **I had to solve the real problems myself.** A hosted platform hides the hard parts. Building the store meant working out how to never sell stock we don't have, how to stay correct when a payment succeeds but a server fails halfway, and how to keep customer data safe. Those are the parts of this report I'm proudest of.

The goals I set at the start still describe the project:

| Goal | How the store meets it |
|---|---|
| Never sell what we don't have | Stock is held for 15 minutes while a customer pays, and an order that is somehow paid after stock ran out is refunded automatically |
| Make fulfilment fast | Bulk label buying, one combined label PDF, packing slips and a pick list |
| Keep the admin hard to misuse | Simple screens, with payment status and fulfilment status tracked separately |
| Keep it cheap to run | Serverless hosting and a database that sleeps when nobody is shopping |
| Handle money safely | Card details never touch our servers; Stripe takes the payment and calculates tax |
| Protect privacy | No personal address or inbox appears anywhere on the site; customers reach us through one contact form |

## Architecture

![System architecture: a browser connects to CloudFront on AWS, which serves photos from S3 and passes requests to the Next.js app on Lambda. The app uses Cognito, SES, Postgres on Neon, Stripe and Shippo. A scheduled job on Lambda closes unpaid Stripe payment pages.](docs/report/architecture.png)

*The shaded box is everything hosted on AWS. The database, Stripe and Shippo sit outside it. The arrow into Shippo starts at the Next.js app and passes behind the Stripe box.*

Everything a visitor loads goes through one front door. Behind it, one Next.js application does the work and calls a few outside services.

| Piece | What it does |
|---|---|
| **CloudFront** | The CDN and the only way in. It serves static files and product photos from S3 and passes every other request to the app. It also stamps each request with a secret header and the visitor's real IP address, which the app relies on (see Security). |
| **Next.js app on Lambda** | The storefront and the admin in one codebase (`src/app`, `src/lib`). It runs only when a request arrives, so idle time costs nothing. |
| **Postgres on Neon** | Products, stock, orders, customers, discount codes and returns. Money and stock need transactions, which is why the data is relational. |
| **Stripe** | The app creates a hosted payment page for each checkout. When the customer pays, Stripe calls the app back ("payment confirmed"), and that message is what creates the order. |
| **Scheduled job on Lambda** | Runs every 15 minutes. It closes Stripe payment pages whose stock hold has run out, retries newsletter requests that failed, and checks for payments that have no order. |
| **Cognito, SES, Shippo** | Sign-in, order emails, and USPS shipping labels. |
| **S3** | Product photos and videos, served through their own CDN address. |

### One order, start to finish

1. **Browse and add to cart.** The cart is a cookie that holds only item ids and quantities. Prices are always re-read from the database.
2. **Checkout holds the stock.** Clicking Checkout reserves the items for 15 minutes, so two people can't buy the last one. This step took the most design work (see Concurrency).
3. **Pay on Stripe.** The customer pays on Stripe's hosted page by card, Apple Pay or Google Pay.
4. **Stripe confirms.** Stripe calls the app. Only then is the order saved and the stock taken, in one database transaction.
5. **Email goes out.** The customer gets an order confirmation with a private link to the order.
6. **Label and ship.** In the admin we buy a USPS label through Shippo, print it, and the order is marked shipped and the customer is emailed the tracking number.

### What it's built with

| Job | Tool | Why this one |
|---|---|---|
| Website and server | Next.js 16, React 19, TypeScript | One codebase for the storefront, the admin and the server logic |
| Database | PostgreSQL on Neon, Drizzle ORM | Relational data with transactions and row locks, which stock counts need |
| Payments and tax | Stripe Checkout, Stripe Tax | Card data stays with Stripe, and sales tax is calculated for us |
| Shipping | Shippo | Finds the USPS rate and returns a printable label |
| Hosting | AWS Lambda, CloudFront, S3, defined in code with SST | Pay only for traffic, and the whole setup is reviewable code (`infra/`) |
| Sign-in | AWS Cognito | Google sign-in or email and password with an emailed code, without storing passwords ourselves |
| Email | AWS SES, Klaviyo | SES sends order emails; Klaviyo handles the newsletter |
| Testing | Vitest, Playwright, k6, GitHub Actions | Every change must pass unit, integration and end-to-end tests before it can merge |
| Monitoring | CloudWatch alarms, Sentry | We hear about errors, attacks and paid orders that failed to save |

## Database design

![Entity relationship diagram with nine tables: products, variants, stock_holds, customers, orders, order_items, discount_codes, returns and return_items, with lines showing how they reference each other.](docs/report/database-schema.webp)

*The nine core tables, with some columns left out for space. A question mark after a type means the column can be empty. The full schema is in `src/lib/db/schema.ts` and also covers collections, images, reviews, rate limits and a few others.*

| Tables | What they hold |
|---|---|
| `products`, `variants` | A product is one design. Each size and color is a variant with its own SKU, price and stock count. The database itself refuses a negative stock count. |
| `stock_holds` | A temporary reservation on a variant, tied to one Stripe checkout and an expiry time. |
| `orders`, `order_items` | An order records the totals, shipping and payment status. Each item copies the name, SKU and price at the time of sale, so old orders stay correct if a product changes later. |
| `customers` | Linked to the sign-in service by `cognito_sub`. An order's customer can be empty, which is how guest checkout works. |
| `discount_codes` | Codes we create, each matched to a Stripe promotion code. Some are issued to one customer as store credit. |
| `returns`, `return_items` | Which items came back, in what quantity, and whether the customer got a refund or a credit code. |

Money is stored as whole cents to avoid rounding errors.

## Failover strategy

The store runs in one AWS region. I don't run a second region or a standby copy; for a store this size I rely on managed services (CloudFront, Lambda, S3, Neon) to survive the failure of a single machine or data center. What I designed myself is how the store behaves when one of its own steps fails, and the rule throughout is the same: **every step can be safely tried again, and nothing is recorded as done until it really is.**

| What fails | What happens |
|---|---|
| **The server fails while saving a paid order** | The Stripe callback answers with an error, so Stripe sends it again later. Saving an order is idempotent: the Stripe checkout id is unique in the `orders` table, so a repeat can never create a second order or take stock twice. A repeat also finishes anything the first attempt left undone, such as the confirmation email. |
| **A payment succeeds but no order ever appears** | The scheduled job compares Stripe's paid checkouts with the `orders` table every 15 minutes and raises an alert for any payment without an order (`src/jobs/paid-without-order.ts`). |
| **An order is paid after its stock ran out** | The order is recorded, refunded in full, the customer is sent an apology, and the order is flagged for us. The refund carries an idempotency key, so a retry can't refund twice. |
| **The scheduled job misses a run** | Nothing is lost. A stock hold stops counting the moment its expiry time passes, whether or not the job has run; the job only tidies up. An alarm fires if the job misses two runs in a row. |
| **An email fails to send** | Each email is "claimed" in the database before sending. If sending fails, the claim is released so the next attempt sends it. Nobody gets an email twice and no email is silently dropped. |
| **The newsletter service is down** | The request is saved in an outbox table and retried with increasing delays, up to ten times. |
| **Shippo doesn't answer a label purchase** | The order is marked "label purchase uncertain" and no second label can be bought until one of us checks. We never pay for two labels for one order. |
| **The database is unreachable** | Pages show an error page with a retry button, the health check reports unhealthy, rate limiting refuses instead of letting everything through, and Stripe keeps retrying its callbacks until the database is back. |
| **Secrets can't be loaded when a server starts** | That server refuses every request and tries again on the next one. It never runs half-configured. |
| **A bad deploy** | Changes go to a staging copy of the store first. Database migrations run before the new code is deployed, and if they fail the deploy stops. Production deploys only by hand, from the `main` branch, and its AWS resources, including the sign-in pool and storage, are protected from deletion. There is no automatic rollback: rolling back means redeploying the previous commit. |

**Backups and recovery.** The repository defines a nightly backup job (`.github/workflows/backup.yml`, `infra/backups.ts`) that dumps each database to a private, encrypted, versioned S3 bucket, keeps dumps for 35 days, and uses a role that can only add files, never read or delete them. `scripts/db/restore-backup.sh` restores a dump and refuses to run against a non-local database unless told explicitly.

**Monitoring.** Ten CloudWatch alarms on production email us when something is wrong: errors in the web app or the scheduled job, a burst of security events, the web function failing or being throttled, the scheduled job crashing or not running, slow responses, a rise in CloudFront 5xx errors, sign-in triggers failing, and email bounce or complaint rates. Errors also go to Sentry with private details redacted first.

## Scaling

- **The web tier scales by itself.** Each request runs in a Lambda function, and AWS runs as many copies as there are simultaneous requests. There are no servers to size. One copy is kept warm in production so the first visitor after a quiet period doesn't wait for a cold start.
- **No server holds state.** Lambda copies share no memory, so everything that must be consistent across them lives in Postgres: stock holds, rate-limit counters, and discount reservations. Ten copies behave exactly like one.
- **Static content never reaches the app.** JavaScript, CSS, fonts and product photos are served by CloudFront. Photos are stored with a one-year immutable cache header, so a returning visitor's browser doesn't ask for them again.
- **The database scales down to zero.** Neon can sleep when nobody is shopping, which is why the scheduled job runs every 15 minutes rather than every minute. The app connects with Neon's serverless driver and keeps one connection pool per Lambda copy.
- **Rate limits shed abusive load.** Checkout, sign-in, password reset, discount codes and the contact form each have a limit per visitor (`src/lib/rate-limit/limits.ts`), so one client can't consume the capacity everyone else needs.
- **The scheduled job does bounded work.** Each run has a time budget and a cap on how much it processes, so a backlog is worked through over several runs instead of one run timing out.
- **Load testing.** `load-tests/` holds k6 scripts that simulate shoppers browsing the home page, collections, product pages and the cart. There are three profiles: a 3-user smoke test, a launch-day test that ramps to 300 simultaneous shoppers and must keep 95% of pages under 1.5 seconds with under 1% failures, and a stress test that steps up to 1,000. They refuse to run against production. They cover browsing only, not checkout, and their results are not recorded in the repository yet.

**The known limit** is the database. Pages are rendered fresh for each visit, so every page view is a Lambda run plus database reads, and many Lambda copies each holding connections could reach Neon's connection limit before Lambda itself runs out. A connection pooler in front of the database and CDN caching for content pages are the next steps if traffic grows.

## Performance

- **Server-rendered by default.** Pages are React Server Components; only the interactive parts (gallery, cart button, video player) ship JavaScript to the browser.
- **Right-sized images.** When a photo is uploaded, the server makes 400, 800 and 1600 pixel WebP versions. Pages list all three in `srcset`, so a phone downloads the small one and a large screen the large one. Photos below the fold load lazily.
- **The hero video never blocks the page.** The server sends a still poster image first, marked high priority, so the page paints immediately. The video is added after the page loads, phones get a smaller file, and visitors who ask for reduced motion get no video at all.
- **Self-hosted fonts.** Two variable fonts are served from our own domain with `font-display: swap`, so text is visible immediately and no third-party font request is needed.
- **Efficient queries.** Listing pages fetch all the variants and images they need in a few batched queries instead of one query per product, the tables are indexed for the lookups pages make (for example stock holds by variant, status and expiry), and a product page's data is loaded once and shared between its metadata and its content.
- **Cold starts are kept rare.** A warm request takes tens of milliseconds of server time and a cold start two to three seconds, which is why production keeps one copy warm. Secrets are fetched once per copy, not once per request.
- **A deliberate trade-off.** Page HTML is not cached at the CDN, because the header shows each visitor's cart and sign-in state and stock must be current. I designed a way to serve the content pages from the CDN (`docs/STATIC_PAGES_PLAN.md`) and decided not to build it yet: those pages already take only a few milliseconds of server time, so the saving is small.

## Authentication

- **Customers sign in through AWS Cognito**, either with Google or with an email and password. The site never sees or stores a password.
- **The sign-in exchange is protected.** It uses the OAuth authorization-code flow with PKCE and a random `state` value that is compared in constant time, so an intercepted code is useless and a forged callback is rejected. The identity token is then verified on our server (signature, issuer, audience and expiry) before anyone is treated as signed in.
- **A second step for password users.** Email-and-password accounts must enter a one-time code emailed to them. Google accounts rely on Google's own sign-in security.
- **Sessions live in cookies that scripts can't read.** They are `HttpOnly`, `Secure` and `SameSite=Lax`. The identity token lasts one hour and a refresh token keeps a device signed in for 30 days. Signing out revokes the refresh token and only works from our own pages.
- **Password reset is our own flow**, because Cognito can't email a reset code to accounts that use emailed sign-in codes. The code is 8 random digits, valid for 15 minutes and usable once. Only a keyed hash of it is stored. Five wrong guesses lock the address until the codes expire. The reply is identical and takes the same time whether or not the address has an account, so the form can't be used to find out who our customers are. A successful reset signs out every other session.
- **One account per person.** If someone signs up with a password and later uses Google with the same verified email (or the other way round), the two are linked, so their orders stay together.
- **Admins must pass four checks:** signed in with Google, a verified email, that email on our allow-list, and membership of the admin group. Anyone else who requests an admin page gets a plain "not found", so the admin doesn't reveal that it exists.
- **Admin access is enforced by a test, not by habit.** `src/lib/admin/admin-guard.test.ts` reads the code's syntax tree and fails the build if any admin page, route or server action does anything before checking for an admin. A matching test covers customer account pages.
- **Guests** view an order through a private link containing a random UUID. An order number alone opens nothing, and a link to an order that belongs to an account sends the visitor to sign in instead.

## Concurrency

The hardest question in the project was: what happens when two things happen at once?

- **Two shoppers, one item left.** Starting checkout runs one database transaction that locks the rows of the items in the cart (`SELECT ... FOR UPDATE`), works out what is really available (stock minus other shoppers' live holds), and inserts all of the holds or none of them. The second shopper waits for the first transaction, then sees the item is taken (`src/lib/checkout/holds.ts`).
- **No deadlocks.** Rows are always locked in the same order (ascending id), so two carts holding the same items in opposite order can't block each other forever.
- **Stripe delivers the same message twice.** The order insert relies on a unique column and `ON CONFLICT DO NOTHING`. The duplicate finds the order already there and stops before touching stock. The order row and the stock decrement commit together or not at all.
- **Rate limits under simultaneous requests.** Each limiter call takes a Postgres advisory lock for its key, counts recent attempts, and records the new one only if it is under the limit. A burst of simultaneous requests can't all slip through.
- **One discount code, two checkouts.** A single-use code is reserved inside the same transaction that holds the stock, and a partial unique index in the database guarantees only one live checkout can hold it.
- **Calls to outside services.** A database lock is never held across a call to Stripe or Shippo. Instead, the order is "claimed" with a single conditional `UPDATE` that only one request can win, the outside call is made, and the result is saved. Calls that create something at Stripe (a payment page, a refund, a promotion code) also carry an idempotency key.
- **A customer cancels while we buy the label.** Cancelling and label buying each claim the order only if the other hasn't, so exactly one of them wins and the order can never be both refunded and shipped.
- **A double-clicked form.** Returns and return labels carry a request id created when the form is shown; the second submission lands on the same row as the first.
- **The database is the last line of defense.** Check constraints refuse negative stock, a trigger refuses returning more units than were bought, and unique indexes back up every "only once" rule, so a bug in the application code still can't corrupt the data.
- **All of this is tested.** The test suite fires simultaneous checkouts at the last unit, delivers the same Stripe event twice, clicks "buy label" several times at once, and submits five cancels together, and checks that exactly one wins each time (for example `src/lib/checkout/start.test.ts`, `src/lib/orders/orders.test.ts`, `src/lib/shipping/buy-label.test.ts`).

## Security

### Protection of user data

- **We never see card numbers.** Payment happens on Stripe's hosted page. Our database stores order totals and Stripe's reference ids, nothing that could be used to charge a card.
- **We never store passwords.** Cognito holds them. Password-reset codes are stored only as keyed hashes.
- **Customers can only see their own data.** Every account query is filtered by the signed-in customer's id, and a test with a real database proves customer A can't read, cancel or review customer B's orders, and that B's order ids look exactly like ids that don't exist.
- **Order links are unguessable.** A guest's order page is reached by a random UUID, is marked not to be indexed by search engines, and sends no referrer to other sites.
- **Prices can't be tampered with.** The cart cookie holds only ids and quantities; prices are re-read from the database at checkout.
- **Uploaded photos are cleaned.** Every upload is checked by its actual content, re-encoded, and stripped of metadata such as GPS location before it is stored.
- **Logs don't leak.** Error reports pass through a redaction step before they are written or sent to Sentry.
- **Old data is deleted.** Expired holds, used reset codes and rate-limit records are removed on a schedule. Contact-form messages are emailed to us and not stored.
- **Our own privacy.** A test fails the build if the business's mailing address ever appears in a page, component or customer email, and the contact form is the only way to reach us, so no inbox address is published. The same placeholders appear in this public copy of the code.

### Protecting the site

- **Only CloudFront can reach the servers.** CloudFront adds a secret header to every request, and the app rejects any request without it (`src/proxy.ts`, `src/lib/origin-lock.ts`). The secret is compared in constant time and a server without it refuses everything. This also means the visitor's IP address, which rate limiting depends on, can't be forged.
- **Stripe callbacks are verified.** The signature on the raw request body is checked, old messages are rejected, and a test-mode message is never accepted by the live store (or the reverse).
- **Rate limiting everywhere it matters,** stored in the database and failing closed: checkout, sign-in, password reset, discount codes, order lookups and the contact form.
- **Browser protections.** A Content Security Policy, HSTS, `X-Frame-Options: DENY` and `frame-ancestors 'none'` against clickjacking, `nosniff`, a same-origin opener policy and a restrictive Permissions Policy are sent with every page (`src/lib/security-headers.ts`).
- **Forged requests.** Server actions accept only same-origin requests, sign-out checks the request's origin explicitly, and the "return to" address after sign-in is reduced to a path on our own site so it can't redirect anyone elsewhere.
- **No SQL injection.** Every query goes through Drizzle with bound parameters.
- **Least privilege in the database.** The site connects as a restricted role, and row-level security is enabled on every table as a backstop so any other database role sees nothing.
- **Outbound requests are restricted.** Label PDFs and Instagram images are fetched only from an exact list of allowed hosts, re-checked after every redirect, so the server can't be tricked into fetching an attacker's address.
- **The development sign-in shortcut can't run in production.** It needs a development build, a non-deployed stage and a localhost site address all at once.

### Secrets and the supply chain

- **No secret is in the repository,** in this copy or the private one. Local development uses a gitignored file of placeholders.
- **Deployed secrets live in AWS Parameter Store, encrypted.** Each function loads them when it starts and has permission to read only its own. They are never placed in a function's environment settings, and a test fails if a new secret skips that path.
- **Live and test keys can't cross environments.** The app rejects live payment keys outside production and test keys in production (`src/lib/env.ts`).
- **Deploys use no long-lived cloud keys.** GitHub Actions takes on a short-lived AWS role through OIDC, and each role trusts exactly one repository and one branch.
- **Third-party code is pinned and audited.** Every GitHub Action is pinned to a commit hash, CI runs with read-only permissions, and CI fails on a known high-severity vulnerability in a production dependency.
- **Staging is private.** The test copy of the store sits behind a password checked at the CDN, before any request reaches the app.

## Honest limits

- One AWS region, with no standby. A regional outage would take the store down until AWS recovers.
- No automatic rollback of a bad deploy.
- Page HTML isn't cached at the CDN, so a very large spike would be limited by database connections.
- Load tests cover browsing, not checkout.

For a store of our size these are the right trade-offs today, and each one has a clear next step if the business outgrows it.
