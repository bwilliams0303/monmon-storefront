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

## Local image storage

Product images go to S3 behind CloudFront in production. Locally, `docker-compose.yml` runs [Adobe S3Mock](https://github.com/adobe/S3Mock) (an S3-compatible emulator with no authentication) on port 9090 and creates the `monmon-images` bucket on start. Objects live inside the container, so they are lost on `docker compose down`.

```bash
npm run db:up        # also starts the s3 service
# put this in .env.local:
# S3_ENDPOINT=http://localhost:9090
# IMAGES_BUCKET=monmon-images
# IMAGES_CDN_URL=http://localhost:9090/monmon-images
# AWS_ACCESS_KEY_ID=local          # dummy values; the emulator ignores them
# AWS_SECRET_ACCESS_KEY=local
```

`S3_ENDPOINT` is for the emulator only; leave it unset for real AWS. The image library is in `src/lib/images/` (`uploadProductImage`, `deleteProductImage`). Integration tests against the emulator run only when `S3_ENDPOINT` is set (the Postgres-backed ones also need `DATABASE_URL`):
`S3_ENDPOINT=http://localhost:9090 DATABASE_URL=postgres://postgres:postgres@localhost:5432/monmon npm test`.

See [docs/PLAN.md](docs/PLAN.md) for the roadmap and open decisions.
