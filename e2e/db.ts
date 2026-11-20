import { createPool } from "../src/lib/db/connect";

/**
 * Tiny DB helpers for assertions the UI can't show (stock holds, stock levels).
 * Uses the same DATABASE_URL as the app (Docker Postgres locally, the service container
 * in CI). Each call opens and closes its own pool so nothing keeps the worker alive.
 */
async function query<T extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set (see README, e2e section).");
  const pool = createPool(url);
  try {
    const result = await pool.query(text, params);
    return result.rows as T[];
  } finally {
    await pool.end();
  }
}

export async function variantBySku(sku: string): Promise<{ id: number; stock: number }> {
  const rows = await query<{ id: number; stock: number }>(
    "select id, stock from variants where sku = $1",
    [sku],
  );
  if (rows.length !== 1) throw new Error(`No variant with sku ${sku}. Did you run npm run db:seed?`);
  return rows[0];
}

/** Holds that currently count against availability (active and not yet expired). */
export async function activeHoldCount(variantId: number): Promise<number> {
  const rows = await query<{ n: string }>(
    "select count(*) as n from stock_holds where variant_id = $1 and status = 'active' and expires_at > now()",
    [variantId],
  );
  return Number(rows[0].n);
}

export async function holdsByStatus(variantId: number): Promise<Record<string, number>> {
  const rows = await query<{ status: string; n: string }>(
    "select status, count(*) as n from stock_holds where variant_id = $1 group by status",
    [variantId],
  );
  return Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]));
}

/** Release every active hold on a variant (test cleanup, so a failed run can't leave stock held). */
export async function releaseActiveHolds(variantId: number): Promise<void> {
  await query(
    "update stock_holds set status = 'released' where variant_id = $1 and status = 'active'",
    [variantId],
  );
}

/** Put on-hand stock back (used only by the Stripe test, which really sells one unit). */
export async function setStock(variantId: number, stock: number): Promise<void> {
  await query("update variants set stock = $2 where id = $1", [variantId, stock]);
}

/** Number of order lines that reference this variant (orders are only created by the webhook). */
export async function orderItemCount(variantId: number): Promise<number> {
  const rows = await query<{ n: string }>(
    "select count(*) as n from order_items where variant_id = $1",
    [variantId],
  );
  return Number(rows[0].n);
}

/**
 * Clear rate-limit counters. All local and CI e2e traffic shares one client key ("local" under
 * `next dev`, "unknown" under `next start` with no proxy), so repeated runs would otherwise hit the
 * checkout and password-reset limits. Test databases only.
 */
export async function clearRateLimits(): Promise<void> {
  await query("delete from rate_limit_hits");
}

/**
 * A guest order straight in the DB (orders are normally only created by the Stripe webhook),
 * for tests of the private order page. Returns the id and the secret link token.
 */
export async function insertTestOrder(input: {
  sessionId: string;
  trackingNumber?: string;
  trackingUrl?: string;
  /** Belongs to this customer (see `customerIdByEmail`); a guest order when omitted. */
  customerId?: number;
  /** How long ago it was placed, by the database clock. Default: just now. */
  secondsAgo?: number;
  items: { name: string; variantLabel: string; unitPriceCents: number; quantity: number }[];
}): Promise<{ id: number; viewToken: string }> {
  const subtotal = input.items.reduce((sum, i) => sum + i.unitPriceCents * i.quantity, 0);
  const shipped = input.trackingNumber !== undefined;
  const rows = await query<{ id: number; view_token: string }>(
    `insert into orders (stripe_checkout_session_id, email, subtotal_cents, shipping_cents, tax_cents, total_cents,
       shipping_address, fulfillment_status, tracking_number, tracking_url, label_carrier, customer_id, created_at)
     values ($1, 'e2e-buyer@example.com', $2, 800, 150, $3,
       '{"name":"E2E Buyer","line1":"1 Test Lane","city":"Orem","state":"UT","postalCode":"84057","country":"US"}'::jsonb,
       $4::fulfillment_status, $5, $6, $7, $8, now() - make_interval(secs => $9::float8))
     returning id, view_token`,
    [
      input.sessionId,
      subtotal,
      subtotal + 800 + 150,
      shipped ? "shipped" : "unfulfilled",
      input.trackingNumber ?? null,
      input.trackingUrl ?? null,
      shipped ? "USPS" : null,
      input.customerId ?? null,
      input.secondsAgo ?? 0,
    ],
  );
  const order = rows[0];
  for (const item of input.items) {
    await query(
      `insert into order_items (order_id, product_name, variant_label, sku, unit_price_cents, quantity)
       values ($1, $2, $3, 'E2E-SKU', $4, $5)`,
      [order.id, item.name, item.variantLabel, item.unitPriceCents, item.quantity],
    );
  }
  return { id: order.id, viewToken: order.view_token };
}

/** Removes an order made by `insertTestOrder` (its items go with it). */
export async function deleteTestOrder(orderId: number): Promise<void> {
  await query("delete from orders where id = $1", [orderId]);
}

/** A customer who is not the signed-in dev user (for an order the viewer does not own). */
export async function insertTestCustomer(cognitoSub: string, email: string): Promise<number> {
  const rows = await query<{ id: number }>(
    "insert into customers (cognito_sub, email) values ($1, $2) returning id",
    [cognitoSub, email],
  );
  return rows[0].id;
}

export async function deleteTestCustomer(customerId: number): Promise<void> {
  await query("delete from customers where id = $1", [customerId]);
}

/** The customers row for an email (made the first time that user opens their account), or null. */
export async function customerIdByEmail(email: string): Promise<number | null> {
  const rows = await query<{ id: number }>("select id from customers where lower(email) = lower($1)", [email]);
  return rows[0]?.id ?? null;
}

/**
 * A discount code row straight in the DB, as the admin or the order emails would make one. The
 * Stripe promotion code id is fake: the cart's Apply button only reads our table (Stripe is only
 * called when a checkout starts). Returns the row id.
 */
export async function insertTestDiscountCode(input: {
  code: string;
  kind: "promo" | "thank_you" | "store_credit";
  percentOff?: number;
  amountOffCents?: number;
}): Promise<number> {
  const rows = await query<{ id: number }>(
    `insert into discount_codes (code, kind, stripe_promotion_code_id, stripe_coupon_id, percent_off, amount_off_cents, active)
     values ($1, $2::discount_kind, $3, $4, $5, $6, true) returning id`,
    [
      input.code,
      input.kind,
      `promo_e2e_${input.code}`,
      `coupon_e2e_${input.code}`,
      input.percentOff ?? null,
      input.amountOffCents ?? null,
    ],
  );
  return rows[0].id;
}

/** Removes codes made by `insertTestDiscountCode`; orders that used them go first (see `deleteTestOrder`). */
export async function deleteTestDiscountCode(codeId: number): Promise<void> {
  await query("delete from discount_codes where id = $1", [codeId]);
}

/** Marks a test order as having used a discount code. */
export async function setOrderDiscountCode(orderId: number, codeId: number): Promise<void> {
  await query("update orders set discount_code_id = $2 where id = $1", [orderId, codeId]);
}

/** Adds `n` visible Instagram posts (ig_media_id "e2e-home-N"; the photo is a file already in /public/photos). */
export async function insertTestSocialPosts(n: number): Promise<void> {
  for (let i = 1; i <= n; i++) {
    await query(
      `insert into social_posts (ig_media_id, permalink, media_type, url_400, url_800, width, height, posted_at)
       values ($1, $2, 'IMAGE', '/photos/story-1-800.webp', '/photos/story-1-800.webp', 800, 800, now() - ($3 || ' hours')::interval)
       on conflict (ig_media_id) do nothing`,
      [`e2e-home-${i}`, `https://www.instagram.com/p/e2e${i}/`, String(i)],
    );
  }
}

/** Removes the posts made by `insertTestSocialPosts`. */
export async function deleteTestSocialPosts(): Promise<void> {
  await query("delete from social_posts where ig_media_id like 'e2e-home-%'");
}
