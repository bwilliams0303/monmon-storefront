# MonMonWeb

Custom online storefront for a clothing business, replacing Shopify.

## Stack

- Next.js (App Router) + TypeScript + Tailwind
- Neon Postgres + Drizzle ORM (Docker Postgres locally)
- Stripe Checkout + webhooks for payments (test mode)
- AWS via SST: Lambda + CloudFront, S3 images (`sharp` generates resized WebP variants at upload time), Cognito auth, SES email

## Getting started

```bash
cp .env.example .env.local
npm install
npm run dev
```

## Local database

Postgres 17 and Neon's WebSocket proxy run in Docker (dev-only credentials, see `docker-compose.yml`).

```bash
npm run db:up        # start Postgres (5432) + wsproxy (5433)
# put this in .env.local:
# DATABASE_URL=postgres://postgres:postgres@localhost:5432/monmon
npm run db:migrate   # apply drizzle/ migrations
npm run db:seed      # sample products (safe to run repeatedly)
npm run db:generate  # after editing src/lib/db/schema.ts: generate a new migration
```

DB integration tests are skipped unless `DATABASE_URL` is set:
`DATABASE_URL=postgres://postgres:postgres@localhost:5432/monmon npm test`.

See [docs/PLAN.md](docs/PLAN.md) for the roadmap and open decisions.
