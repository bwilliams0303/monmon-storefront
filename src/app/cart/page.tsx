import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { CartStatus, CART_HEADING_ID } from "@/components/cart-status";
import { CartLineSubmit } from "@/components/cart-line-submit";
import { CartCheckoutButton } from "@/components/cart-checkout-button";
import { CartLineIntent, CartLineItem, CartBandanaFrame, CartFigure, CartLineTotal, CartPendingProvider, CartSummaryFrame } from "@/components/cart-pending";
import { FreeBandanaMessages, type FreeBandanaView } from "@/components/cart-free-bandana";
import { CartDiscount, type AppliedDiscount } from "@/components/cart-discount";
import { HolidayShippingNote } from "@/components/holiday-shipping-note";
import { Price } from "@/components/price";
import { ProductImage } from "@/components/product-image";
import { getSession } from "@/lib/auth/dal";
import { removeFromCartAction, setQuantityAction } from "@/lib/cart/actions";
import { earnsFreeBandana, FREE_BANDANA_LABEL, setUnits } from "@/lib/cart/free-bandana";
import { getBandanaOptions } from "@/lib/cart/free-bandana-data";
import { cartDiscountLines, cartRuleLines, getCartDetail, type CartDetail, type CartLineDetail } from "@/lib/cart/queries";
import { cartNotice } from "@/lib/cart/notices";
import { readCart, readDiscountCode, readFreeBandanaVariant } from "@/lib/cart/store";
import { formatPrice } from "@/lib/catalog/format";
import { AUDIENCES } from "@/lib/catalog/shop";
import { checkoutAllowedFor } from "@/lib/checkout/access";
import { freeShippingMessage, qualifiesForFreeShipping } from "@/lib/checkout/free-shipping";
import { getDb } from "@/lib/db";
import { discountDisplay } from "@/lib/discounts/display";
import {
  discountOffCents,
  itemsTotalAfterCode,
  reachedLines,
  reachesSomeLines,
  type DiscountLine,
  type DiscountTerms,
} from "@/lib/discounts/sale";
import { validateDiscountCode } from "@/lib/discounts/validate";
import { currentCustomerId } from "@/lib/discounts/viewer";
import { isStoreClosed } from "@/lib/stage";
import { STORE_CONFIG } from "@/lib/store-config";

export const metadata: Metadata = {
  title: "Cart",
  robots: { index: false, follow: false },
};

function lineWarning(line: CartLineDetail): string | null {
  switch (line.status) {
    case "unavailable":
      return "This item is no longer available. Remove it to continue.";
    case "sold_out":
      return "Sold out. Remove it to continue.";
    case "short":
      return `Only ${line.available} left. Lower the quantity to continue.`;
    default:
      return null;
  }
}

/**
 * The code in the cookie, checked again for whoever is looking at the cart right now, and against
 * the cart as it is now (an all-sale cart no longer qualifies). `terms` is set only for a code that
 * works; `offCents` is what it takes off (sale items left out, except for store credit).
 */
async function appliedDiscount(
  lines: readonly DiscountLine[],
): Promise<{ view: AppliedDiscount; terms: DiscountTerms | null; offCents: number } | null> {
  const code = await readDiscountCode();
  if (!code) return null;
  const db = getDb();
  const check = await validateDiscountCode(db, code, { customerId: await currentCustomerId(db), lines });
  if (check.ok) {
    const reachedSubtotal = reachedLines(lines, check.discount.kind).reduce((sum, line) => sum + line.totalCents, 0);
    return {
      view: {
        code: check.discount.code,
        ...discountDisplay(check.discount, reachedSubtotal, {
          kind: check.discount.kind,
          saleItemsLeftOut: reachesSomeLines(lines, check.discount.kind),
        }),
        problem: null,
      },
      terms: check.discount,
      offCents: discountOffCents(lines, check.discount),
    };
  }
  // A code that can't be used right now changes nothing: checkout stops until it is removed.
  return {
    view: { code, worth: "", problem: check.message, signIn: check.reason === "sign_in" },
    terms: null,
    offCents: 0,
  };
}

/**
 * What the cart says about the free bandana offer, from the database's view of the cart. The
 * "no longer free" notice also needs the cookie that remembers which bandana was free; the cookie
 * only decides whether the notice shows, never a price.
 */
async function freeBandanaView(detail: CartDetail): Promise<FreeBandanaView> {
  const rules = cartRuleLines(detail.lines);
  const sets = setUnits(rules);
  const qualifies = earnsFreeBandana(rules);
  const hasBandana = detail.lines.some((line) => line.role === "bandana" && line.status !== "unavailable");
  const options = (qualifies && !hasBandana) || sets === 1 ? await getBandanaOptions() : [];

  const remembered = qualifies ? undefined : await readFreeBandanaVariant();
  const lostLine =
    remembered === undefined
      ? undefined
      : detail.lines.find((line) => line.variantId === remembered && line.role === "bandana" && line.status !== "unavailable");
  return {
    invite: qualifies && !hasBandana ? options : [],
    oneMoreSet: sets === 1 && (hasBandana || options.length > 0),
    lost: lostLine
      ? { variantId: lostLine.variantId, priceCents: lostLine.unitPriceCents, quantity: lostLine.quantity }
      : null,
  };
}

export default async function CartPage(props: PageProps<"/cart">) {
  const notice = cartNotice((await props.searchParams).notice);

  const cart = await readCart();
  const detail = await getCartDetail(cart);

  const itemCount = detail.lines.reduce((sum, line) => sum + line.quantity, 0);
  const linesKey = detail.lines.map((line) => `${line.variantId}:${line.quantity}`).join(",");

  if (detail.lines.length === 0) {
    return (
      <>
      <CartStatus itemCount={itemCount} linesKey={linesKey} />
      <div className="container-page py-10 sm:py-16">
        <div className="mx-auto max-w-md py-8 text-center sm:py-16">
          {notice ? <NoticeBanner>{notice}</NoticeBanner> : null}
          <h1 id={CART_HEADING_ID} tabIndex={-1} className="heading-serif page-title focus:outline-none">Your cart is empty</h1>
          <p className="mt-4 text-stone">Add something you love and it will show up here.</p>
          <nav aria-label="Shop by who it's for" className="mt-6 flex flex-wrap justify-center gap-2">
            {AUDIENCES.map((audience) => (
              <Link key={audience.slug} href={`/collections/${audience.slug}`} className="chip">
                {audience.label}
              </Link>
            ))}
          </nav>
          <Link href="/collections/all" className="btn-primary mt-8">
            Keep shopping
          </Link>
        </div>
      </div>
      </>
    );
  }

  // While the store is closed only admins may check out; everyone else sees a disabled button.
  // The session is only read when closed, so an open store pays nothing extra here.
  const storeClosed = isStoreClosed();
  const canStartCheckout = !storeClosed || checkoutAllowedFor(await getSession());

  const bandanaView = await freeBandanaView(detail);
  const discountLines = cartDiscountLines(detail.lines);
  const discount = await appliedDiscount(discountLines);

  // Free shipping counts the items total AFTER the discount code and before tax (see free-shipping.ts).
  const threshold = STORE_CONFIG.freeShippingThresholdCents;
  const itemsAfterDiscount = itemsTotalAfterCode(discountLines, discount?.terms);
  const shipsFree = qualifiesForFreeShipping(itemsAfterDiscount);
  const progress = Math.max(0, Math.min(100, Math.round((itemsAfterDiscount / threshold) * 100)));

  return (
    <>
    <CartStatus itemCount={itemCount} linesKey={linesKey} />
    <div className="container-page py-10 sm:py-16">
      <h1 id={CART_HEADING_ID} tabIndex={-1} className="heading-serif page-title focus:outline-none">Cart</h1>
      {notice ? <NoticeBanner>{notice}</NoticeBanner> : null}

      <CartPendingProvider>
      <div className="mt-8 grid gap-10 sm:mt-10 lg:grid-cols-[1fr_24rem] lg:gap-16">
        {/* self-start: don't stretch to the summary's height, or the bottom hairline floats far below the last item. */}
        <div className="self-start">
          <CartBandanaFrame>
            <FreeBandanaMessages view={bandanaView} />
          </CartBandanaFrame>
          <ul className="divide-y divide-line border-y border-line">
            {detail.lines.map((line) => {
              const warning = lineWarning(line);
              const unavailable = line.status === "unavailable";
              // Screen-reader name that tells variants of one product apart.
              const itemName = [line.productName ?? "item", line.variantLabel].filter(Boolean).join(", ");
              return (
                <CartLineItem key={line.variantId} variantId={line.variantId}>
                  <div className="aspect-4/5 w-24 shrink-0 overflow-hidden bg-photo sm:w-32">
                    {line.image ? (
                      <ProductImage
                        image={line.image}
                        sizes="128px"
                        alt="" // the product name beside it names the item
                        className="h-full w-full object-cover"
                      />
                    ) : null}
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-3">
                    <div className="flex justify-between gap-4">
                      <div>
                        <p className="heading-serif text-[22px] sm:text-[26px]">
                          {line.productSlug ? (
                            <Link href={`/products/${line.productSlug}`} className="hover:underline">
                              {line.productName}
                            </Link>
                          ) : (
                            "Unavailable item"
                          )}
                        </p>
                        {line.variantLabel ? (
                          <p className="mt-1 text-small text-stone">{line.variantLabel}</p>
                        ) : null}
                        {unavailable ? null : line.freeUnits ? (
                          <div className="mt-1 text-small text-stone">
                            <p className="font-medium text-olive">{FREE_BANDANA_LABEL}</p>
                            <p>
                              1 at{" "}
                              <span className="text-christmas-red">
                                <span className="sr-only">Free: </span>
                                {formatPrice(0)}
                              </span>{" "}
                              <s className="decoration-1"><span className="sr-only">Regular price </span>{formatPrice(line.unitPriceCents)}</s>
                            </p>
                            {line.quantity > 1 ? (
                              <p>
                                {line.quantity - 1} at{" "}
                                <Price point={{ priceCents: line.unitPriceCents, compareAtCents: line.compareAtCents }} /> each
                              </p>
                            ) : null}
                          </div>
                        ) : (
                          <p className="text-small text-stone">
                            <Price point={{ priceCents: line.unitPriceCents, compareAtCents: line.compareAtCents }} /> each
                          </p>
                        )}
                      </div>
                      {unavailable ? null : (
                        <CartLineTotal
                          variantId={line.variantId}
                          quantity={line.quantity}
                          unitPriceCents={line.unitPriceCents}
                          totalCents={line.lineTotalCents}
                          // The free bandana line's total follows a server rule, so it is never worked out here.
                          guessTotal={line.role !== "bandana" && line.freeUnits === 0}
                        />
                      )}
                    </div>

                    {warning ? (
                      <p role="alert" className="bg-lemon-soft px-3 py-2 text-small text-moss">
                        {warning}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                      {unavailable ? null : (
                        <form
                          // Remount when the quantity changes so the select shows the saved value
                          // (React resets uncontrolled fields after an action).
                          key={`${line.variantId}-${line.quantity}`}
                          action={setQuantityAction}
                          className="flex min-w-0 flex-wrap items-center gap-x-2"
                        >
                          <input type="hidden" name="variantId" value={line.variantId} />
                          <CartLineIntent kind="set" />
                          <label htmlFor={`qty-${line.variantId}`} className="label-caps">
                            Quantity
                            <span className="sr-only"> for {itemName}</span>
                          </label>
                          <select
                            id={`qty-${line.variantId}`}
                            name="quantity"
                            defaultValue={line.quantity}
                            className="input min-h-11 w-20 py-1"
                          >
                            {Array.from(
                              { length: STORE_CONFIG.maxQuantityPerLine },
                              (_, i) => i + 1,
                            ).map((n) => (
                              <option key={n} value={n}>
                                {n}
                              </option>
                            ))}
                          </select>
                          <CartLineSubmit
                            label="Update"
                            pendingLabel="Updating..."
                            className="link-caps inline-flex min-h-11 items-center px-1"
                          >
                            <span className="sr-only"> quantity for {itemName}</span>
                          </CartLineSubmit>
                        </form>
                      )}
                      <form action={removeFromCartAction}>
                        <input type="hidden" name="variantId" value={line.variantId} />
                        <CartLineIntent kind="remove" />
                        <CartLineSubmit
                          label="Remove"
                          pendingLabel="Removing..."
                          className="link-caps inline-flex min-h-11 items-center pr-1 text-stone"
                        >
                          <span className="sr-only"> {itemName}</span>
                        </CartLineSubmit>
                      </form>
                    </div>
                  </div>
                </CartLineItem>
              );
            })}
          </ul>
        </div>

        <CartSummaryFrame className="card h-fit lg:sticky lg:top-[calc(var(--top-bars-height,0px)+1.5rem)]">
          <h2 id="summary-heading" className="heading-serif text-h4">
            Order summary
          </h2>
          {/* Every charge Stripe will add is listed here: items, shipping (below), then tax at checkout. */}
          <dl className="mt-5 space-y-2 text-moss">
            <div className="flex justify-between">
              <dt>Subtotal</dt>
              <dd>
                <CartFigure>{formatPrice(detail.subtotalCents)}</CartFigure>
              </dd>
            </div>
            {discount?.terms && discount.offCents > 0 ? (
              <div className="flex justify-between">
                <dt>Discount</dt>
                <dd>
                  <CartFigure>-{formatPrice(discount.offCents)}</CartFigure>
                </dd>
              </div>
            ) : null}
            <div className="flex justify-between">
              <dt>Shipping</dt>
              <dd>Chosen at checkout</dd>
            </div>
            <div className="flex justify-between">
              <dt>Sales tax</dt>
              <dd>Calculated at checkout</dd>
            </div>
          </dl>

          <div className="mt-5 border-t border-line pt-5">
            <CartDiscount applied={discount?.view ?? null} />
          </div>

          <div className="mt-5 border-t border-line pt-5">
            <p className="text-small text-moss">
              <CartFigure align="left">{freeShippingMessage(itemsAfterDiscount, discount?.terms != null)}</CartFigure>
            </p>
            <div aria-hidden="true" className="mt-3 h-1 w-full bg-line-strong">
              <div className="h-full bg-olive" style={{ width: `${progress}%` }} />
            </div>
            <p className="mt-3 text-small text-stone">
              {shipsFree
                ? "Standard shipping is free on this order."
                : `Standard shipping is ${formatPrice(STORE_CONFIG.shippingFlatRateCents)}, free when your items total is ${formatPrice(threshold)} or more after any discount code, before tax.`}{" "}
              Express is {formatPrice(STORE_CONFIG.expressShippingRateCents)}. You choose at checkout. US shipping only.
            </p>
            <HolidayShippingNote className="mt-3" />
          </div>

          <div className="mt-6">
            {canStartCheckout ? (
              <>
                <CartCheckoutButton disabled={!detail.canCheckout} />
                <p className="mt-3 text-small text-stone">
                  Clicking Checkout holds your items for {STORE_CONFIG.holdMinutes} minutes while you pay.
                </p>
                {storeClosed ? (
                  <p id="checkout-admin-note" className="mt-3 text-small text-moss">
                    Store is closed to the public. You&apos;re checking out as an admin; this is a
                    real charge in live mode.
                  </p>
                ) : null}
              </>
            ) : (
              <>
                <button type="button" disabled aria-describedby="checkout-closed" className="btn-primary w-full">
                  Checkout
                </button>
                <p id="checkout-closed" className="mt-3 text-small text-moss">
                  Checkout opens soon. Your cart is saved here until then.
                </p>
              </>
            )}
            <p className="mt-4 text-small text-stone">
              Before you pay, see our{" "}
              <Link href="/policies/shipping" className="link-inline-loose">
                Shipping
              </Link>{" "}
              and{" "}
              <Link href="/policies/returns" className="link-inline-loose">
                Returns &amp; refunds
              </Link>{" "}
              policies.
            </p>
          </div>
        </CartSummaryFrame>
      </div>
      </CartPendingProvider>
    </div>
    </>
  );
}

function NoticeBanner({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="my-6 bg-lemon-soft p-4 text-left text-small text-moss">
      {children}
    </p>
  );
}
