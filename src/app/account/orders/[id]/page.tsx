import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCustomer } from "@/lib/auth/dal";
import { getCustomerOrder } from "@/lib/auth/orders";
import { formatPrice } from "@/lib/catalog/format";
import { getDb } from "@/lib/db";
import { orderNumber } from "@/lib/email/templates";
import { getReviewTargets } from "@/lib/reviews/service";
import { formatOrderDate, orderStatusLabel } from "../../format";

export const metadata: Metadata = {
  title: "Order details",
  robots: { index: false, follow: false },
};

function safeHttpUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export default async function OrderDetailPage(props: PageProps<"/account/orders/[id]">) {
  const { id } = await props.params;
  const { customer } = await requireCustomer(`/account/orders/${encodeURIComponent(id)}`);

  // Someone else's order and a missing order look the same: 404.
  const found = await getCustomerOrder(getDb(), customer.id, id);
  if (!found) notFound();
  const { order, items } = found;
  const reviewTargets = await getReviewTargets(getDb(), customer.id, order);

  const address = order.shippingAddress;
  const addressLines = address
    ? [
        address.name,
        address.line1,
        address.line2,
        [address.city, address.state, address.postalCode].filter(Boolean).join(", "),
        address.country,
      ].filter((line): line is string => Boolean(line))
    : [];
  const trackingUrl = safeHttpUrl(order.trackingUrl);

  const totals: [string, string][] = [["Subtotal", formatPrice(order.subtotalCents)]];
  if (order.discountCents > 0) totals.push(["Discount", `-${formatPrice(order.discountCents)}`]);
  totals.push(["Shipping", formatPrice(order.shippingCents)], ["Tax", formatPrice(order.taxCents)]);

  const reviewLinkLabel = {
    pending: "Edit your review (pending approval)",
    approved: "Edit your review",
    rejected: "Edit your review (rejected)",
  } as const;

  return (
    <div className="mx-auto max-w-3xl">
      <Link
        href="/account"
        className="rounded text-sm text-neutral-700 underline hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
      >
        All orders
      </Link>
      <h1 className="mt-3 text-2xl font-semibold text-neutral-900">
        Order {orderNumber(order)}
      </h1>
      <p className="mt-1 text-neutral-700">
        Placed {formatOrderDate(order.createdAt)} &middot; {orderStatusLabel(order.status)}
      </p>

      <ul className="mt-6 divide-y divide-neutral-200 border-y border-neutral-200">
        {items.map((item) => (
          <li key={item.id} className="flex items-start justify-between gap-4 py-4">
            <div>
              <p className="font-medium text-neutral-900">{item.productName}</p>
              <p className="text-sm text-neutral-700">{item.variantLabel}</p>
              <p className="text-sm text-neutral-700">Qty {item.quantity}</p>
              {(() => {
                const target = item.variantId ? reviewTargets.get(item.variantId) : undefined;
                return target ? (
                  <Link
                    href={`/products/${target.slug}#write-review`}
                    className="mt-1 inline-block rounded text-sm text-neutral-700 underline hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
                  >
                    {target.status ? reviewLinkLabel[target.status] : "Write a review"}
                  </Link>
                ) : null;
              })()}
            </div>
            <p className="text-sm font-medium text-neutral-900">
              {formatPrice(item.unitPriceCents * item.quantity)}
            </p>
          </li>
        ))}
      </ul>

      <dl className="mt-4 ml-auto max-w-xs space-y-1 text-sm">
        {totals.map(([label, value]) => (
          <div key={label} className="flex justify-between text-neutral-700">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
        <div className="flex justify-between border-t border-neutral-200 pt-2 font-semibold text-neutral-900">
          <dt>Total</dt>
          <dd>{formatPrice(order.totalCents)}</dd>
        </div>
      </dl>

      <div className="mt-8 grid gap-6 sm:grid-cols-2">
        <section aria-labelledby="ship-to">
          <h2 id="ship-to" className="text-sm font-semibold text-neutral-900">
            Shipping address
          </h2>
          {addressLines.length > 0 ? (
            <address className="mt-1 text-sm not-italic text-neutral-700">
              {addressLines.map((line, index) => (
                <span key={index} className="block">
                  {line}
                </span>
              ))}
            </address>
          ) : (
            <p className="mt-1 text-sm text-neutral-700">Not available.</p>
          )}
        </section>
        <section aria-labelledby="tracking">
          <h2 id="tracking" className="text-sm font-semibold text-neutral-900">
            Tracking
          </h2>
          {trackingUrl || order.trackingNumber ? (
            <p className="mt-1 text-sm text-neutral-700">
              {trackingUrl ? (
                <a
                  href={trackingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded underline hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
                >
                  {order.trackingNumber ?? "Track your package"}
                </a>
              ) : (
                order.trackingNumber
              )}
            </p>
          ) : (
            <p className="mt-1 text-sm text-neutral-700">
              Tracking appears here once your order ships.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
