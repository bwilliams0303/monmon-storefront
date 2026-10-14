import Link from "next/link";
import { formatPrice } from "@/lib/catalog/format";
import { orderNumber } from "@/lib/email/templates";
import {
  addressLines,
  formatOrderDate,
  orderProgress,
  safeHttpUrl,
  totalsRows,
} from "@/lib/orders/display";
import type { ReviewTarget } from "@/lib/reviews/service";
import type { Order } from "@/lib/db/schema";
import type { ThankYouView } from "@/lib/orders/thank-you";
import type { OrderViewItem } from "@/lib/orders/view";

const reviewLinkLabel = {
  pending: "Edit your review (pending approval)",
  approved: "Edit your review",
  rejected: "Edit your review (rejected)",
} as const;

type Props = {
  order: Order;
  items: readonly OrderViewItem[];
  /** Account page only: variant id -> where the customer stands with reviewing it. */
  reviewTargets?: ReadonlyMap<number, ReviewTarget>;
  /** The order's thank-you code, when it has one that is still good. */
  thankYou?: ThankYouView | null;
  /** Rendered under the order number (a back link, the cancel button, a sign-in note). */
  children?: React.ReactNode;
};

/**
 * The order, as a customer sees it. Shared by the private link page (/orders/[token]) and
 * the signed-in page (/account/orders/[id]) so they never drift apart.
 */
export function OrderDetail({ order, items, reviewTargets, thankYou, children }: Props) {
  const progress = orderProgress(order);
  const address = addressLines(order);
  const trackingUrl = safeHttpUrl(order.trackingUrl);
  const hasTracking = Boolean(order.trackingNumber) || trackingUrl !== null;
  const totals = totalsRows(order);
  const grandTotal = totals[totals.length - 1];

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="heading-serif text-3xl">Order {orderNumber(order)}</h1>
      <p className="mt-1 text-ink-600">Placed {formatOrderDate(order.createdAt)}</p>
      <p className="mt-3 text-ink-900">
        <span className="bg-lemon-soft px-2 py-0.5">{progress.headline}</span>
        {progress.refund ? (
          <span className="ml-2 bg-cream-300 px-2 py-0.5">{progress.refund}</span>
        ) : null}
        <span className="ml-3 text-sm text-ink-600">{progress.detail}</span>
      </p>

      {order.canceledAt ? (
        <p className="mt-4 border border-line bg-cream-200 p-4 text-sm text-ink-900">
          You canceled this order. We refunded {formatPrice(order.totalCents)} to your original
          payment method; it can take 5 to 10 business days to appear.
        </p>
      ) : null}

      {children}

      <section aria-labelledby="tracking" className="mt-8">
        <h2 id="tracking" className="label-caps">
          Tracking
        </h2>
        {hasTracking ? (
          <div className="mt-2 bg-lemon-soft p-5">
            {order.trackingNumber ? (
              <>
                <p className="text-sm text-ink-600">
                  Tracking number{order.labelCarrier ? ` (${order.labelCarrier})` : ""}
                </p>
                <p className="mt-1 break-all text-lg text-ink-900">{order.trackingNumber}</p>
              </>
            ) : null}
            {trackingUrl ? (
              <a
                href={trackingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary mt-3"
              >
                Track your package
              </a>
            ) : null}
          </div>
        ) : (
          <p className="mt-2 text-ink-600">
            We will email your tracking number as soon as your order ships.
          </p>
        )}
      </section>

      <h2 className="label-caps mt-8">Items</h2>
      <ul className="mt-2 divide-y divide-line border-y border-line">
        {items.map((item) => {
          const target = item.variantId ? reviewTargets?.get(item.variantId) : undefined;
          return (
            <li key={item.id} className="flex items-start gap-4 py-4">
              <div className="photo-frame h-20 w-20 shrink-0">
                {item.image ? (
                  // eslint-disable-next-line @next/next/no-img-element -- already-resized 400px WebP from our CDN
                  <img
                    src={item.image.url}
                    alt={item.image.alt || item.productName}
                    width={80}
                    height={80}
                    loading="lazy"
                  />
                ) : null}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-ink-900">{item.productName}</p>
                <p className="text-sm text-ink-600">{item.variantLabel}</p>
                <p className="text-sm text-ink-600">Qty {item.quantity}</p>
                {target ? (
                  <Link
                    href={`/products/${target.slug}#write-review`}
                    className="mt-1 inline-block text-sm text-ink-600 underline hover:text-ink-900"
                  >
                    {target.status ? reviewLinkLabel[target.status] : "Write a review"}
                  </Link>
                ) : null}
              </div>
              <p className="text-sm text-ink-900">
                {formatPrice(item.unitPriceCents * item.quantity)}
              </p>
            </li>
          );
        })}
      </ul>

      <dl className="mt-4 ml-auto max-w-xs space-y-1 text-sm">
        {totals.slice(0, -1).map(([label, value]) => (
          <div key={label} className="flex justify-between text-ink-600">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
        <div className="flex justify-between border-t border-line pt-2 text-ink-900">
          <dt>{grandTotal[0]}</dt>
          <dd>{grandTotal[1]}</dd>
        </div>
      </dl>

      {thankYou ? (
        <section aria-labelledby="thank-you-code" className="mt-8 bg-lemon-soft p-5">
          <h2 id="thank-you-code" className="label-caps">
            Your thank-you code
          </h2>
          <p className="mt-2 text-sm text-ink-900">{thankYou.value}</p>
          <p className="mt-1 break-all text-2xl tracking-wide text-ink-900">{thankYou.code}</p>
          <p className="mt-1 text-sm text-ink-900">{thankYou.note}</p>
        </section>
      ) : null}

      <section aria-labelledby="ship-to" className="mt-8">
        <h2 id="ship-to" className="label-caps">
          Shipping address
        </h2>
        {address.length > 0 ? (
          <address className="mt-1 text-sm not-italic text-ink-600">
            {address.map((line, index) => (
              <span key={index} className="block">
                {line}
              </span>
            ))}
          </address>
        ) : (
          <p className="mt-1 text-sm text-ink-600">Not available.</p>
        )}
      </section>
    </div>
  );
}
