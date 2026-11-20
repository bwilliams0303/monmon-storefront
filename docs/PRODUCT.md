# Product

<!-- impeccable:product-schema 1 -->

Drawn from the owner's "Mon Mon Style Guide v4" and `CLAUDE.md`. If they disagree with this file, they win.

## Platform

web

## Users

- **Shoppers:** parents buying matching sleepwear for the whole family, baby to adult, often on a phone. Some buy as gifts.
- **The store's admin:** the person who does most order fulfilment isn't technical. Admin screens must be simple and hard to misuse.

## Product Purpose

The online store for Mon Mon: family sleepwear and baby basics, made to match, baby to adult. It is built from scratch and uses Stripe hosted Checkout. Success means a parent can find a print, pick every size the family needs and check out with confidence.

## Positioning

**Luxury is the angle, not the word.** Mon Mon should look and sound like a high-end sleepwear house, while being priced for real families.

- One family, one print: three prints a season, each made to match from baby to adult.
- Lead with how it feels and the problem it solves: softer nights, little ones settling in, everyone waking up comfortable. Don't lead with seasons or discounts.
- Offers stay quiet and rare. A gift with purchase or a private code for the email list beats a loud site-wide sale.
- The promise: easy exchanges for store credit.

## Voice

Calm and warm. Short sentences, one idea each, like a note from a friend with very good taste.

- **Say:** "Softer nights for the whole family." · "Silky-soft bamboo that breathes while you sleep." · "Made to match, baby to adult."
- **Price lines stay plain:** "From $68", with no "only", "just" or "steal".
- **Never write:** "luxury", "luxe", "premium", "cheap", "dupe", hard-sell urgency, exclamation-point overload, or emojis in headlines.

## Constraints

- **Fabric claims:** describe how it feels (soft, silky, breathable, comfortable). Don't promise "cooling", "temperature regulating", "hypoallergenic" or anything medical without test results. Name the fabric as the factory spec does, for example "viscose from bamboo".
- **Privacy:** no city or home location in customer-facing copy. Customers reach the store only through `/contact`; no email address is published.
- **Proof:** no fake press logos, invented reviews, customers or statistics.
- **Accessibility:** WCAG 2.1 AA, enforced by `src/lib/design/contrast.test.ts` and `e2e/a11y*.spec.ts`.
- **Photos:** faces cropped out or turned away. Shot on white, warm white or a fluffy cream chair, in soft natural light.
