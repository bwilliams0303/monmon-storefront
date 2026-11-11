// One-time discount codes (the thank-you code in order emails, store credit). Each is a Stripe
// promotion code that can be redeemed once, mirrored in the `discount_codes` table.
//
// This runs in the Next server AND in the per-minute cron Lambda (see src/jobs/expire-holds.ts),
// so it must NOT import "server-only", "@/lib/db" (index), "@/lib/env" or "@/lib/stripe".
// Relative imports only, and the database and Stripe client are passed in.
import { randomInt } from "node:crypto";
import { and, asc, eq, isNotNull, isNull, lte, notExists, or, sql } from "drizzle-orm";
import type Stripe from "stripe";
import type { Db } from "../db"; // type only: erased, so "server-only" is never loaded
import { reportError } from "../monitoring/report";
import {
  discountCodes,
  orders,
  thankYouOffer,
  type DiscountCode,
  type DiscountKind,
  type ThankYouOffer,
} from "../db/schema";

/** The bits of the Stripe client this module uses (tests pass a fake). */
export type OneTimeStripe = {
  coupons: Pick<Stripe["coupons"], "create" | "del">;
  promotionCodes: Pick<Stripe["promotionCodes"], "create" | "update" | "list">;
};

/** Reason saved on the order's thank-you code when the customer cancels. Also the retry key for switching it off. */
export const CODE_OFF_REASON_CANCELED = "Order canceled";
/** Reason saved on the thank-you code when the order is fully refunded any other way. */
export const CODE_OFF_REASON_REFUNDED = "Order refunded";

export type OneTimeDeps = { db: Db; stripe: OneTimeStripe };

export type IssuedCode = {
  id: number;
  code: string;
  /** Exactly one of percentOff / amountOffCents is set. */
  percentOff: number | null;
  amountOffCents: number | null;
  expiresAt: Date | null;
  activatesAt: Date | null;
};

// ---- Code text ----

/** No 0/O, 1/I or L, so a code read off an email can't be mistyped. Letters and digits only (Stripe allows a-z, A-Z, 0-9, -). */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
/**
 * Random characters after the prefix. A store-credit code is worth real money and anyone can try
 * codes at checkout, so it gets 12 (31^12, about 59 bits). Thank-you codes are small and keep 8.
 * Longest result is CREDIT + 12 = 18, inside the 3 to 20 characters the admin's code rules allow.
 */
const CODE_SUFFIX_LENGTH = { thank_you: 8, store_credit: 12, welcome: 8 } as const;
const MAX_CODE_ATTEMPTS = 5;

const CODE_PREFIXES = { thank_you: "THANKS", store_credit: "CREDIT", welcome: "WELCOME" } as const;

/** e.g. THANKS7K2M9XQA: a readable prefix then random characters (8 by default, 31^8 combinations). Always 3 to 20 letters and numbers, so the admin's code rules accept it. */
export function generateCode(prefix: string, suffixLength: number = CODE_SUFFIX_LENGTH.thank_you): string {
  let suffix = "";
  for (let i = 0; i < suffixLength; i++) suffix += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return `${prefix}${suffix}`;
}

// ---- The thank-you offer ----

export async function getThankYouOffer(db: Db): Promise<ThankYouOffer | null> {
  const [offer] = await db.select().from(thankYouOffer).where(eq(thankYouOffer.id, 1));
  return offer ?? null;
}

function offerAmount(offer: Pick<ThankYouOffer, "percentOff" | "amountOffCents">) {
  return offer.percentOff !== null
    ? { percent_off: offer.percentOff }
    : { amount_off: offer.amountOffCents ?? 0, currency: "usd" };
}

/** The offer, with a Stripe coupon id (created the first time it is needed). Null when the offer is off. */
async function offerWithCoupon({ db, stripe }: OneTimeDeps): Promise<(ThankYouOffer & { stripeCouponId: string }) | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const offer = await getThankYouOffer(db);
    if (!offer || !offer.enabled) return null;
    if (offer.stripeCouponId) return { ...offer, stripeCouponId: offer.stripeCouponId };

    const coupon = await stripe.coupons.create({ ...offerAmount(offer), duration: "once", name: "Thank-you code" });
    // Keep only one coupon id, and only if the offer is still what the coupon was made for.
    const [saved] = await db
      .update(thankYouOffer)
      .set({ stripeCouponId: coupon.id })
      .where(
        and(
          eq(thankYouOffer.id, 1),
          isNull(thankYouOffer.stripeCouponId),
          offer.percentOff !== null
            ? eq(thankYouOffer.percentOff, offer.percentOff)
            : eq(thankYouOffer.amountOffCents, offer.amountOffCents ?? 0),
        ),
      )
      .returning();
    if (saved?.stripeCouponId) return { ...saved, stripeCouponId: saved.stripeCouponId };
    // Lost a race (another call saved its coupon first, or the offer changed): drop ours and look again.
    await stripe.coupons.del(coupon.id).catch(() => {});
  }
  throw new Error("The thank-you offer kept changing while a code was being made");
}

// ---- Shared pieces ----

function toIssued(row: DiscountCode): IssuedCode {
  return {
    id: row.id,
    code: row.code,
    percentOff: row.percentOff,
    amountOffCents: row.amountOffCents,
    expiresAt: row.expiresAt,
    activatesAt: row.activatesAt,
  };
}

/**
 * Creates the Stripe promotion code for a claimed row and stores its id. Safe to run again
 * for the same row, also at the same time: the row is locked while it runs, and Stripe is
 * given an idempotency key derived from the row's code text, so there is exactly one promotion code.
 */
async function completeRow({ db, stripe }: OneTimeDeps, rowId: number): Promise<DiscountCode> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(discountCodes).where(eq(discountCodes.id, rowId)).for("update");
    if (!row) throw new Error(`Discount code row ${rowId} not found`);
    if (row.stripePromotionCodeId) return row;
    if (!row.stripeCouponId) throw new Error(`Discount code row ${rowId} has no Stripe coupon`);

    const startsNow = !row.deactivatedReason && (!row.activatesAt || row.activatesAt.getTime() <= Date.now());
    const promotion = await stripe.promotionCodes.create(
      {
        promotion: { type: "coupon", coupon: row.stripeCouponId },
        code: row.code,
        active: startsNow,
        ...(row.maxRedemptions !== null ? { max_redemptions: row.maxRedemptions } : {}),
        ...(row.expiresAt ? { expires_at: Math.floor(row.expiresAt.getTime() / 1000) } : {}),
      },
      // The code text, not the row id: ids restart at 1 in every database, but every database
      // (local, tests, staging) shares one Stripe account, so only the code is unique across them.
      { idempotencyKey: `one-time-code-${row.code}` },
    );
    const [done] = await tx
      .update(discountCodes)
      .set({ stripePromotionCodeId: promotion.id, active: startsNow })
      .where(eq(discountCodes.id, rowId))
      .returning();
    return done;
  });
}

const DAY_MS = 24 * 60 * 60 * 1000;

// ---- Thank-you codes ----

async function findThankYou(db: Db, orderId: number): Promise<DiscountCode | undefined> {
  const [row] = await db
    .select()
    .from(discountCodes)
    .where(and(eq(discountCodes.kind, "thank_you"), eq(discountCodes.sourceOrderId, orderId)));
  return row;
}

/**
 * Issues the order's thank-you code: one unique, single-use code per order, valid from
 * `activatesAt` for the offer's number of days. Returns null when the offer is turned off.
 *
 * Safe to call twice or at the same time for one order: the database row is claimed first
 * (a unique index allows one thank-you row per order), then the Stripe promotion code is
 * created once under that row's lock. A retry after a failure finishes the half-done row.
 * While `activatesAt` is in the future the code exists but is switched off; activateDueCodes
 * switches it on later.
 */
export async function issueThankYouCode(
  deps: OneTimeDeps,
  { orderId, activatesAt }: { orderId: number; activatesAt: Date },
): Promise<IssuedCode | null> {
  const { db } = deps;
  let row = await findThankYou(db, orderId);
  if (!row) {
    const offer = await offerWithCoupon(deps);
    if (!offer) return null;
    const expiresAt = new Date(activatesAt.getTime() + offer.validDays * DAY_MS);

    for (let attempt = 0; !row; attempt++) {
      if (attempt >= MAX_CODE_ATTEMPTS) throw new Error("Could not find an unused thank-you code");
      const [claimed] = await db
        .insert(discountCodes)
        .values({
          code: generateCode(CODE_PREFIXES.thank_you, CODE_SUFFIX_LENGTH.thank_you),
          kind: "thank_you",
          sourceOrderId: orderId,
          stripeCouponId: offer.stripeCouponId,
          percentOff: offer.percentOff,
          amountOffCents: offer.amountOffCents,
          maxRedemptions: 1,
          active: false,
          activatesAt,
          expiresAt,
        })
        .onConflictDoNothing()
        .returning();
      // Nothing inserted: another call just claimed this order (use its row), or the code text collided (try another).
      row = claimed ?? (await findThankYou(db, orderId));
    }
  }
  return toIssued(await completeRow(deps, row.id));
}

// ---- Any other one-time code (store credit) ----

/**
 * A one-time code worth a fixed dollar amount (store credit) or a percentage (welcome code),
 * usable once, with no expiry and active straight away unless told otherwise. If Stripe fails,
 * nothing is kept and the error is thrown. Give exactly one of `amountOffCents` / `percentOff`.
 */
export async function createOneTimeCode(
  { db, stripe }: OneTimeDeps,
  input: {
    kind?: Exclude<DiscountKind, "promo">;
    amountOffCents?: number;
    percentOff?: number;
    sourceOrderId?: number | null;
    /** For `welcome` codes: the only customer who can use it. */
    issuedToCustomerId?: number | null;
    expiresAt?: Date | null;
    activatesAt?: Date | null;
  },
): Promise<IssuedCode> {
  const kind = input.kind ?? "store_credit";
  const { amountOffCents = null, percentOff = null } = input;
  if ((amountOffCents === null) === (percentOff === null)) {
    throw new Error("A one-time code needs either an amount in cents or a percent, not both");
  }
  if (amountOffCents !== null && (!Number.isSafeInteger(amountOffCents) || amountOffCents <= 0)) {
    throw new Error("A one-time code needs a positive amount in cents");
  }
  if (percentOff !== null && (!Number.isInteger(percentOff) || percentOff < 1 || percentOff > 100)) {
    throw new Error("A one-time code's percent must be a whole number from 1 to 100");
  }
  const coupon = await stripe.coupons.create({
    ...(amountOffCents !== null ? { amount_off: amountOffCents, currency: "usd" } : { percent_off: percentOff as number }),
    duration: "once",
    name: kind === "store_credit" ? "Store credit" : kind === "welcome" ? "Welcome code" : "One-time code",
  });

  let row: DiscountCode | undefined;
  try {
    for (let attempt = 0; !row; attempt++) {
      if (attempt >= MAX_CODE_ATTEMPTS) throw new Error("Could not find an unused code");
      [row] = await db
        .insert(discountCodes)
        .values({
          code: generateCode(CODE_PREFIXES[kind], CODE_SUFFIX_LENGTH[kind]),
          kind,
          sourceOrderId: input.sourceOrderId ?? null,
          issuedToCustomerId: input.issuedToCustomerId ?? null,
          stripeCouponId: coupon.id,
          amountOffCents,
          percentOff,
          maxRedemptions: 1,
          active: false,
          activatesAt: input.activatesAt ?? null,
          expiresAt: input.expiresAt ?? null,
        })
        .onConflictDoNothing()
        .returning();
    }
    return toIssued(await completeRow({ db, stripe }, row.id));
  } catch (error) {
    // Without a promotion code nobody can use the coupon, so drop the half-made row and coupon.
    if (row) {
      await db
        .delete(discountCodes)
        .where(and(eq(discountCodes.id, row.id), isNull(discountCodes.stripePromotionCodeId)))
        .catch(() => {});
    }
    await stripe.coupons.del(coupon.id).catch(() => {});
    throw error;
  }
}

// ---- Switching codes on and off ----

/** Most codes handled per run, so one cron run stays well inside the Lambda timeout. */
const ACTIVATE_BATCH_SIZE = 50;

export type ActivateResult = {
  /** Switched on in Stripe and in the database. */
  activated: number;
  /** Left off for good because the order was canceled or refunded (the reason is saved). */
  leftOff: number;
  /** Could not be processed this run (Stripe trouble); retried on the next run. */
  failed: number;
};

/**
 * Switches on codes whose start time has passed, in Stripe first and then in the database,
 * but only while the order they were issued for is still paid and not canceled. Otherwise
 * the code stays off and the reason is saved for the admin. One code failing does not stop the rest.
 */
export async function activateDueCodes(
  { db, stripe }: OneTimeDeps,
  now: Date = new Date(),
  /** Epoch ms. Once passed, no new code is started; the rest wait for the next run. */
  deadline?: number,
): Promise<ActivateResult> {
  const due = await db
    .select({
      code: discountCodes,
      orderId: orders.id,
      paymentStatus: orders.paymentStatus,
      fulfillmentStatus: orders.fulfillmentStatus,
    })
    .from(discountCodes)
    .leftJoin(orders, eq(orders.id, discountCodes.sourceOrderId))
    .where(
      and(
        eq(discountCodes.active, false),
        isNull(discountCodes.deactivatedReason),
        isNotNull(discountCodes.stripePromotionCodeId),
        isNotNull(discountCodes.activatesAt),
        lte(discountCodes.activatesAt, now),
      ),
    )
    .orderBy(asc(discountCodes.activatesAt), asc(discountCodes.id))
    .limit(ACTIVATE_BATCH_SIZE);

  const result: ActivateResult = { activated: 0, leftOff: 0, failed: 0 };
  for (const { code, orderId, paymentStatus, fulfillmentStatus } of due) {
    if (deadline !== undefined && Date.now() >= deadline) break;
    try {
      let reason: string | null = null;
      if (orderId === null) {
        if (code.kind === "thank_you") reason = "Order not found";
      } else if (fulfillmentStatus === "canceled") {
        reason = CODE_OFF_REASON_CANCELED;
      } else if (paymentStatus !== "paid") {
        reason = CODE_OFF_REASON_REFUNDED;
      }
      if (!reason && code.expiresAt && code.expiresAt.getTime() <= now.getTime()) {
        reason = "Expired before it started";
      }

      if (reason) {
        await db
          .update(discountCodes)
          .set({ deactivatedReason: reason })
          .where(and(eq(discountCodes.id, code.id), isNull(discountCodes.deactivatedReason)));
        result.leftOff++;
        continue;
      }

      // Stripe first; if it fails the row stays as it was and the next run tries again.
      await stripe.promotionCodes.update(code.stripePromotionCodeId as string, { active: true });
      const [saved] = await db
        .update(discountCodes)
        .set({ active: true })
        .where(
          and(
            eq(discountCodes.id, code.id),
            eq(discountCodes.active, false),
            isNull(discountCodes.deactivatedReason),
          ),
        )
        .returning({ id: discountCodes.id });
      // Switched off (order canceled) while we were switching it on? Then put Stripe back.
      // Checked again after our save, in case the reason landed in between.
      const [after] = saved
        ? await db
            .select({ reason: discountCodes.deactivatedReason })
            .from(discountCodes)
            .where(eq(discountCodes.id, code.id))
        : [];
      if (saved && !after?.reason) {
        result.activated++;
      } else {
        await stripe.promotionCodes.update(code.stripePromotionCodeId as string, { active: false });
        result.leftOff++;
      }
    } catch (error) {
      reportError(error, { label: `Could not switch on discount code ${code.id}` });
      result.failed++;
    }
  }
  return result;
}

/**
 * Switches off the order's thank-you code with a reason the admin will see, unless it has
 * already been used. The database goes first (off, with the reason), so a code that is being
 * switched on at the same moment can never stay on; then Stripe is switched off. If Stripe
 * fails the reason is kept and the code counts as failed: call again with the same reason to
 * retry just the Stripe part. Returns how many codes are now off in both places and how many
 * could not be switched off in Stripe.
 */
export async function deactivateUnusedCodesForOrder(
  { db, stripe }: OneTimeDeps,
  orderId: number,
  reason: string,
): Promise<{ deactivated: number; failed: number }> {
  const unused = await db
    .select({ id: discountCodes.id, stripePromotionCodeId: discountCodes.stripePromotionCodeId })
    .from(discountCodes)
    .where(
      and(
        eq(discountCodes.kind, "thank_you"),
        eq(discountCodes.sourceOrderId, orderId),
        // No reason yet, or the same reason from an earlier call whose Stripe step may have failed.
        or(isNull(discountCodes.deactivatedReason), eq(discountCodes.deactivatedReason, reason)),
        notExists(
          db
            .select({ one: sql`1` })
            .from(orders)
            .where(eq(orders.discountCodeId, discountCodes.id)),
        ),
      ),
    );

  const result = { deactivated: 0, failed: 0 };
  for (const row of unused) {
    try {
      const [saved] = await db
        .update(discountCodes)
        .set({ active: false, deactivatedReason: reason })
        .where(and(eq(discountCodes.id, row.id), isNull(discountCodes.deactivatedReason)))
        .returning({ stripePromotionCodeId: discountCodes.stripePromotionCodeId });
      // Use the id from the update: a code still being set up may have got its Stripe id since we looked.
      const promotionCodeId = saved?.stripePromotionCodeId ?? row.stripePromotionCodeId;
      if (promotionCodeId) {
        await stripe.promotionCodes.update(promotionCodeId, { active: false });
      }
      result.deactivated++;
    } catch (error) {
      reportError(error, { label: `Could not switch off discount code ${row.id}` });
      result.failed++;
    }
  }
  return result;
}
