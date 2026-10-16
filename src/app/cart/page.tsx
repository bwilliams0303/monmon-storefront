import type { Metadata } from "next";
import Link from "next/link";
import { CartCheckoutButton } from "@/components/cart-checkout-button";
import { ProductImage } from "@/components/product-image";
import { getSession } from "@/lib/auth/dal";
import { removeFromCartAction, setQuantityAction } from "@/lib/cart/actions";
import { getCartDetail, type CartLineDetail } from "@/lib/cart/queries";
import { readCart } from "@/lib/cart/store";
import { formatPrice } from "@/lib/catalog/format";
import { checkoutAllowedFor } from "@/lib/checkout/access";
import { isStoreClosed } from "@/lib/stage";
import { STORE_CONFIG } from "@/lib/store-config";

export const metadata: Metadata = {
  title: "Cart",
  robots: { index: false, follow: false },
};

const NOTICES: Record<string, string> = {
  stock:
    "Some items in your cart changed while we were checking stock. Nothing was charged. Review the notes below.",
  canceled: "Checkout was canceled. Your cart is still here.",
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

export default async function CartPage(props: PageProps<"/cart">) {
  const noticeKey = (await props.searchParams).notice;
  const notice = typeof noticeKey === "string" ? NOTICES[noticeKey] : undefined;

  const cart = await readCart();
  const detail = await getCartDetail(cart);

  if (detail.lines.length === 0) {
    return (
      <div className="mx-auto max-w-md py-12 text-center">
        {notice ? <p className="mb-6 text-sm text-ink-600">{notice}</p> : null}
        <h1 className="heading-serif text-3xl">Your cart is empty</h1>
        <p className="mt-4 text-ink-600">Add something you love and it will show up here.</p>
        <Link href="/collections/all" className="btn-secondary mt-6 inline-block">
          Keep shopping
        </Link>
      </div>
    );
  }

  // While the store is closed only admins may check out; everyone else sees a disabled button.
  // The session is only read when closed, so an open store pays nothing extra here.
  const storeClosed = isStoreClosed();
  const canStartCheckout = !storeClosed || checkoutAllowedFor(await getSession());

  const freeShippingGap = STORE_CONFIG.freeShippingThresholdCents - detail.subtotalCents;

  return (
    <div>
      <h1 className="heading-serif text-3xl">Cart</h1>
      {notice ? (
        <p role="status" className="mt-4 border border-line bg-cream-200 p-4 text-sm text-ink-900">
          {notice}
        </p>
      ) : null}

      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_20rem] lg:gap-12">
        <ul className="divide-y divide-line border-y border-line">
          {detail.lines.map((line) => {
            const warning = lineWarning(line);
            const unavailable = line.status === "unavailable";
            // Screen-reader name that tells variants of one product apart.
            const itemName = [line.productName ?? "item", line.variantLabel].filter(Boolean).join(", ");
            return (
              <li key={line.variantId} className="flex gap-4 py-6">
                <div className="aspect-square w-24 shrink-0 overflow-hidden bg-cream-300">
                  {line.image ? (
                    <ProductImage
                      image={line.image}
                      sizes="96px"
                      alt="" // the product name beside it names the item
                      className="h-full w-full object-cover"
                    />
                  ) : null}
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex justify-between gap-4">
                    <div>
                      <p className="text-ink-900">
                        {line.productSlug ? (
                          <Link href={`/products/${line.productSlug}`} className="hover:underline">
                            {line.productName}
                          </Link>
                        ) : (
                          "Unavailable item"
                        )}
                      </p>
                      {line.variantLabel ? (
                        <p className="text-sm text-ink-600">{line.variantLabel}</p>
                      ) : null}
                      {unavailable ? null : (
                        <p className="text-sm text-ink-600">
                          {formatPrice(line.unitPriceCents)} each
                        </p>
                      )}
                    </div>
                    {unavailable ? null : (
                      <p className="text-ink-900">{formatPrice(line.lineTotalCents)}</p>
                    )}
                  </div>

                  {warning ? (
                    <p role="alert" className="border-l-2 border-berry-700 pl-3 text-sm text-ink-900">
                      {warning}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-4">
                    {unavailable ? null : (
                      <form
                        // Remount when the quantity changes so the select shows the saved value
                        // (React resets uncontrolled fields after an action).
                        key={`${line.variantId}-${line.quantity}`}
                        action={setQuantityAction}
                        className="flex items-center gap-2"
                      >
                        <input type="hidden" name="variantId" value={line.variantId} />
                        <label
                          htmlFor={`qty-${line.variantId}`}
                          className="text-sm text-ink-600"
                        >
                          Quantity
                          <span className="sr-only"> for {itemName}</span>
                        </label>
                        <select
                          id={`qty-${line.variantId}`}
                          name="quantity"
                          defaultValue={line.quantity}
                          className="input w-auto px-2 py-1 text-sm"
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
                        <button
                          type="submit"
                          className="text-sm text-sage-700 underline hover:text-ink-900"
                        >
                          Update
                          <span className="sr-only"> quantity for {itemName}</span>
                        </button>
                      </form>
                    )}
                    <form action={removeFromCartAction}>
                      <input type="hidden" name="variantId" value={line.variantId} />
                      <button
                        type="submit"
                        className="text-sm text-ink-600 underline hover:text-ink-900"
                      >
                        Remove
                        <span className="sr-only"> {itemName}</span>
                      </button>
                    </form>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>

        <aside aria-labelledby="summary-heading" className="card h-fit">
          <h2 id="summary-heading" className="label-caps">
            Order summary
          </h2>
          <dl className="mt-4 flex justify-between text-ink-900">
            <dt>Subtotal</dt>
            <dd>{formatPrice(detail.subtotalCents)}</dd>
          </dl>
          <p className="mt-3 text-sm text-ink-600">
            {freeShippingGap <= 0
              ? "Your order ships free."
              : `Shipping is ${formatPrice(STORE_CONFIG.shippingFlatRateCents)}, free on orders over ${formatPrice(STORE_CONFIG.freeShippingThresholdCents)} (${formatPrice(freeShippingGap)} to go).`}{" "}
            Tax is calculated at checkout. US shipping only.
          </p>
          <div className="mt-6">
            {canStartCheckout ? (
              <>
                <CartCheckoutButton disabled={!detail.canCheckout} />
                {storeClosed ? (
                  <p id="checkout-admin-note" className="mt-2 text-sm text-ink-900">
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
                <p id="checkout-closed" className="mt-2 text-sm text-ink-900">
                  Checkout opens soon. Your cart is saved here until then.
                </p>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
