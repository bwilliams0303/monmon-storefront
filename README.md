# MonMonWeb

Custom online storefront for a clothing business, built from scratch.

## Stack

- Next.js 16 (App Router), TypeScript, Tailwind
- Neon Postgres + Drizzle ORM (Postgres in Docker locally)
- Stripe Checkout + webhooks (test mode only until launch)
- AWS via SST: Lambda + CloudFront, S3 images (`sharp` makes resized WebP variants), Cognito sign-in, SES email
- Vitest for unit/integration tests, Playwright for end-to-end tests

This Next.js version has breaking changes from older ones. Read the guides in `node_modules/next/dist/docs/` before changing framework-level code.

## Prerequisites

- Node 24 (pinned in `.nvmrc`: run `nvm use` in the repo folder). On an Apple-silicon Mac, use an arm64 build; Intel builds need Rosetta.
- Docker (for local Postgres, the Neon WebSocket proxy and the S3 emulator)
- Optional: the [Stripe CLI](https://docs.stripe.com/stripe-cli), only to test webhooks

## Local setup

```bash
npm install
cp .env.example .env.local     # then edit it, see below
npm run db:up                  # Postgres (5432), wsproxy (5433), S3 emulator (9090)
npm run db:migrate             # apply drizzle/ migrations
npm run db:seed                # sample products and collections (safe to repeat)
npm run dev                    # http://localhost:3000
```

`.env.local` is gitignored. Never commit real secrets.

What you need in `.env.local`:

| Variable | Local value |
|---|---|
| `DATABASE_URL` | `postgres://postgres:postgres@localhost:5432/monmon` (real) |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3000` |
| `PASSWORD_RESET_SECRET` | any random 32+ characters, e.g. `openssl rand -base64 48` |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | placeholders are fine (`sk_test_placeholder`, `whsec_placeholder`) until you test real payments; the key must start with `sk_test_` |
| `S3_ENDPOINT`, `IMAGES_BUCKET`, `IMAGES_CDN_URL`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | `http://localhost:9090`, `monmon-images`, `http://localhost:9090/monmon-images`, `local`, `local` (emulator ignores the keys) |
| `AWS_REGION`, `SES_FROM_EMAIL`, `COGNITO_*`, `SHIPPO_API_TOKEN` | placeholders (`SHIPPO_API_TOKEN` must start with `shippo_test_`); these services are not reachable locally |
| `ADMIN_EMAILS` | comma-separated admin emails; include your dev user |

Environment validation is lazy (`src/lib/env.ts`), so pages that do not touch a service work with a placeholder for it. Email is logged to the console outside production.

### Signing in locally

Cognito cannot run on a laptop, so `next dev` can fake a signed-in user:

```bash
DEV_AUTH_USER=dev@example.invalid     # signs every request in as this user
DEV_AUTH_ADMIN=true                   # also an admin (the email must also be in ADMIN_EMAILS)
```

This is honored only under `next dev` with a localhost `NEXT_PUBLIC_SITE_URL` (never in `next build` / `next start`). A warning is logged while it is active. Never set it in a deployed environment. With it on, `/auth/login` skips its chooser page; leave it unset to see the real sign-in page.

## Database commands

```bash
npm run db:up         # start the Docker services (waits until healthy)
npm run db:migrate    # apply migrations
npm run db:seed       # seed data; stock is only set on first insert, so re-seeding keeps it
npm run db:generate   # after editing src/lib/db/schema.ts: generate a new migration
```

The seed includes a sold-out variant (Classic Tee Black/XL) and a one-left variant (Classic Tee White/S) that the e2e tests rely on. S3 emulator objects are lost on `docker compose down`; Postgres data survives (volume `monmon_pgdata`).

## Checks and tests

```bash
npm run lint
npm run typecheck
npm test                         # unit tests; DB and S3 tests skip unless configured
```

DB and S3 integration tests run only when their env vars are set:

```bash
DATABASE_URL=postgres://postgres:postgres@localhost:5432/monmon npm test
S3_ENDPOINT=http://localhost:9090 DATABASE_URL=postgres://postgres:postgres@localhost:5432/monmon npm test
```

(`DATABASE_URL` and `S3_ENDPOINT` come from `.env.local` only for the app, not for Vitest, so pass them as shown.)

### End-to-end tests (Playwright)

One-time browser install: `npx playwright install chromium`.

```bash
npm run test:e2e                      # starts `next dev` on :3000 (or reuses a running one)
E2E_PORT=3113 npm run test:e2e        # use another port (also sets NEXT_PUBLIC_SITE_URL for the app)
DEV_AUTH_USER= npm run test:e2e       # dev sign-in override off: runs the sign-in page test, skips account/admin
npx playwright show-report            # after a failed run in CI mode
```

The suite needs the seeded Docker database and reads `.env.local` for `DATABASE_URL` and the dev override. It covers browsing, variants and stock, the cart, checkout failure handling with a placeholder Stripe key (friendly error, no hold left behind), the forgot-password response, account/admin pages via the dev override, and a basic landmark/heading check. Tests keep state in per-test cookies and clean up any stock holds they cause.

Tests that need something missing skip themselves:

- Account and admin tests need `DEV_AUTH_USER` (and `DEV_AUTH_ADMIN=true`) under `next dev`. They are tagged `@dev-auth` and skip under `next start`.
- The placeholder-key checkout test skips if a real Stripe test key is configured.

CI (`.github/workflows/ci.yml`, job `e2e`) runs the same suite against a production build (`E2E_SERVER=start`) with fake env values, uploading the Playwright report if it fails. You can reproduce that locally by building, setting `E2E_SERVER=start`, and exporting the same fake values.

### Stripe checkout test (optional, test mode only)

`e2e/stripe-checkout.spec.ts` pays on Stripe's hosted page with Stripe's published test cards (`4242 4242 4242 4242` succeeds, `4000 0000 0000 0002` is declined). It is skipped unless `STRIPE_SECRET_KEY` is a real `sk_test_` key (not the placeholder) and `E2E_STRIPE=1`.

```bash
# .env.local: STRIPE_SECRET_KEY=sk_test_... (from your Stripe test-mode dashboard)
E2E_STRIPE=1 npm run test:e2e e2e/stripe-checkout.spec.ts
```

To also verify the order, stock decrement and converted holds, forward webhooks and add `E2E_STRIPE_WEBHOOKS=1`:

```bash
npm run stripe:listen
# copy the printed whsec_... into STRIPE_WEBHOOK_SECRET in .env.local, restart dev server
E2E_STRIPE=1 E2E_STRIPE_WEBHOOKS=1 npm run test:e2e e2e/stripe-checkout.spec.ts
```

That run creates a real order in your local database; the test restores the variant's stock afterwards but the order stays. Use the same `stripe listen` setup for manual checkout testing. Never use real card data.

## Project layout

```
src/app/            routes: storefront, /cart, /checkout, /account, /admin, /auth, /api/webhooks/stripe
src/components/     shared UI (storefront, admin, reviews)
src/lib/            server logic by domain: catalog, cart, checkout, orders, auth, admin, images,
                    reviews, shipping, email, db (schema + client), env, stripe
src/proxy.ts        origin lock (403 unless the request came through CloudFront) and optimistic redirect for /account and /admin (real checks are in src/lib/auth/dal.ts)
drizzle/            generated SQL migrations
scripts/            migrate and seed scripts
infra/, sst.config.ts   SST (AWS) infrastructure
e2e/                Playwright tests and DB helpers
docs/               PLAN.md (roadmap), STATUS.md (status, decisions, deploy prerequisites)
```

## Branches and environments

`feature/*` -> PR -> `development` (local testing) -> `staging` (deployed SST stage `staging`) -> `main` (deployed stage `production`). Development and staging share one Stripe sandbox, "Mon Mon LLC sandbox"; production uses it too during prelaunch and switches to live mode at launch. Pushing to `staging` deploys staging automatically; production deploys only from a manual "Run workflow" of the Deploy action on `main`. SST sets `APP_STAGE` on deploy; live Stripe/Shippo keys are accepted only when it is `production`. Details and the one-time AWS/GitHub setup: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

For local webhooks, run `npm run stripe:listen` (needs the Stripe CLI) and put the printed `whsec_...` into `STRIPE_WEBHOOK_SECRET` in `.env.local`.

## Deploying

Staging (`https://staging.wearmonmon.com`, password-protected) runs the full store. Production (`https://wearmonmon.com`) is a prelaunch signup page until launch. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the deploy workflow and setup. See [docs/STATUS.md](docs/STATUS.md) ("Needed from the human before a deploy") and [docs/PLAN.md](docs/PLAN.md) for prerequisites, placeholders to replace and open decisions.
