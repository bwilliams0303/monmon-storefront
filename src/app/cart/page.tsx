import type { Metadata } from "next";
import Link from "next/link";
import { CartCheckoutButton } from "@/components/cart-checkout-button";
import { ProductImage } from "@/components/product-image";
import { removeFromCartAction, setQuantityAction } from "@/lib/cart/actions";
import { getCartDetail, type CartLineDetail } from "@/lib/cart/queries";
import { readCart } from "@/lib/cart/store";
import { formatPrice } from "@/lib/catalog/format";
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

const buttonClass =
  "inline-block rounded-md bg-neutral-900 px-6 py-3 text-sm font-medium text-white hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900";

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
      <div className="py-12 text-center">
        {notice ? <p className="mb-6 text-sm text-neutral-700">{notice}</p> : null}
        <h1 className="text-2xl font-semibold text-neutral-900">Your cart is empty</h1>
        <p className="mt-2 text-neutral-700">Add something you love and it will show up here.</p>
        <Link href="/collections/all" className={`mt-6 ${buttonClass}`}>
          Keep shopping
        </Link>
      </div>
    );
  }

  const freeShippingGap = STORE_CONFIG.freeShippingThresholdCents - detail.subtotalCents;

  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">Cart</h1>
      {notice ? (
        <p role="status" className="mt-4 rounded-md bg-neutral-100 p-3 text-sm text-neutral-900">
          {notice}
        </p>
      ) : null}

      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_20rem] lg:gap-12">
        <ul className="divide-y divide-neutral-200 border-y border-neutral-200">
          {detail.lines.map((line) => {
            const warning = lineWarning(line);
            const unavailable = line.status === "unavailable";
            // Screen-reader name that tells variants of one product apart.
            const itemName = [line.productName ?? "item", line.variantLabel].filter(Boolean).join(", ");
            return (
              <li key={line.variantId} className="flex gap-4 py-5">
                <div className="h-24 w-20 shrink-0 overflow-hidden rounded-md bg-neutral-100">
                  {line.image ? (
                    <ProductImage
                      image={line.image}
                      sizes="80px"
                      alt="" // the product name beside it names the item
                      className="h-full w-full object-cover"
                    />
                  ) : null}
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex justify-between gap-4">
                    <div>
                      <p className="font-medium text-neutral-900">
                        {line.productSlug ? (
                          <Link href={`/products/${line.productSlug}`} className="hover:underline">
                            {line.productName}
                          </Link>
                        ) : (
                          "Unavailable item"
                        )}
                      </p>
                      {line.variantLabel ? (
                        <p className="text-sm text-neutral-700">{line.variantLabel}</p>
                      ) : null}
                      {unavailable ? null : (
                        <p className="text-sm text-neutral-700">
                          {formatPrice(line.unitPriceCents)} each
                        </p>
                      )}
                    </div>
                    {unavailable ? null : (
                      <p className="font-medium text-neutral-900">
                        {formatPrice(line.lineTotalCents)}
                      </p>
                    )}
                  </div>

                  {warning ? (
                    <p role="alert" className="text-sm font-medium text-red-700">{warning}</p>
                  ) : null}

                  <div className="flex items-center gap-4">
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
                          className="text-sm text-neutral-700"
                        >
                          Quantity
                          <span className="sr-only"> for {itemName}</span>
                        </label>
                        <select
                          id={`qty-${line.variantId}`}
                          name="quantity"
                          defaultValue={line.quantity}
                          className="rounded-md border border-neutral-300 bg-white px-2 py-1 text-sm text-neutral-900"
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
                          className="rounded-md border border-neutral-300 px-3 py-1 text-sm text-neutral-900 hover:bg-neutral-50"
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
                        className="text-sm text-neutral-700 underline hover:text-neutral-900"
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

        <aside aria-labelledby="summary-heading" className="h-fit rounded-md bg-neutral-50 p-5">
          <h2 id="summary-heading" className="text-lg font-semibold text-neutral-900">
            Order summary
          </h2>
          <dl className="mt-4 flex justify-between text-neutral-900">
            <dt>Subtotal</dt>
            <dd className="font-medium">{formatPrice(detail.subtotalCents)}</dd>
          </dl>
          <p className="mt-3 text-sm text-neutral-700">
            {freeShippingGap <= 0
              ? "Your order ships free."
              : `Shipping is ${formatPrice(STORE_CONFIG.shippingFlatRateCents)}, free on orders over ${formatPrice(STORE_CONFIG.freeShippingThresholdCents)} (${formatPrice(freeShippingGap)} to go).`}{" "}
            Tax is calculated at checkout. US shipping only.
          </p>
          <div className="mt-5">
            <CartCheckoutButton disabled={!detail.canCheckout} />
          </div>
        </aside>
      </div>
    </div>
  );
}
