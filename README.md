# MonMonWeb

Custom online storefront for a clothing business, replacing Shopify.

## Stack

- Next.js (App Router) + TypeScript + Tailwind
- Postgres (ORM TBD: Prisma or Drizzle)
- Stripe Checkout + webhooks for payments
- Cloudflare R2 for images; `sharp` generates resized variants at upload time
- Resend for transactional email

## Getting started

```bash
cp .env.example .env.local
npm install
npm run dev
```

See [docs/PLAN.md](docs/PLAN.md) for the roadmap and open decisions.
