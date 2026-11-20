import Link from "next/link";
import { FREE_BANDANA_LABEL, isFreeBandanaLine } from "@/lib/cart/free-bandana";
import { formatPrice } from "@/lib/catalog/format";
import { contactPath } from "@/lib/site";
import { addressLines, formatOrderDate, orderNumber, orderProgress, safeHttpUrl, totalsRows } from "@/lib/orders/display";
import type { ReviewTarget } from "@/lib/reviews/service";
import type { Order } from "@/lib/db/schema";
import type { ThankYouView } from "@/lib/orders/thank-you";
import type { OrderViewItem } from "@/lib/orders/view";
import { PageTitleBand } from "@/components/page-title-band";
import { NewTabNote } from "@/components/new-tab-note";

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
  /** The trail shown in the title band above the heading (its parent page links back). */
  breadcrumbs?: { href?: string; label: string }[];
  /** Rendered under the order number (the cancel button, a sign-in note). */
  children?: React.ReactNode;
};

/**
 * The order, as a customer sees it. Shared by the private link page (/orders/[token]) and
 * the signed-in page (/account/orders/[id]) so they never drift apart.
 */
export function OrderDetail({ order, items, reviewTargets, thankYou, breadcrumbs, children }: Props) {
  const progress = orderProgress(order);
  const address = addressLines(order);
  const trackingUrl = safeHttpUrl(order.trackingUrl);
  const hasTracking = Boolean(order.trackingNumber) || trackingUrl !== null;
  const totals = totalsRows(order);
  const grandTotal = totals[totals.length - 1];

  return (
    <>
      <PageTitleBand
        title={`Order ${orderNumber(order)}`}
        intro={`Placed ${formatOrderDate(order.createdAt)}`}
        breadcrumbs={breadcrumbs}
      />
      <div className="container-page pb-20 pt-10 sm:pb-28 sm:pt-12">
      <div className="max-w-[840px]">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-2 text-moss">
          <span className="badge">{progress.headline}</span>
          {progress.refund ? <span className="tag">{progress.refund}</span> : null}
          <span className="text-small text-stone">{progress.detail}</span>
        </p>

        {order.canceledAt ? (
          <p className="card mt-6 text-small text-moss">
            You canceled this order. We refunded {formatPrice(order.totalCents)} to your original payment
            method; it can take 5 to 10 business days to appear.
          </p>
        ) : null}

        {children}

        <section aria-labelledby="tracking" className="mt-12 border-t border-olive pt-6">
          <h2 id="tracking" className="heading-serif text-h3 sm:text-h2">
            Tracking
          </h2>
          {hasTracking ? (
            <div className="card mt-4">
              {order.trackingNumber ? (
                <>
                  <p className="text-small text-stone">
                    Tracking number{order.labelCarrier ? ` (${order.labelCarrier})` : ""}
                  </p>
                  <p className="mt-1 break-all text-lead text-moss">{order.trackingNumber}</p>
                </>
              ) : null}
              {trackingUrl ? (
                <a href={trackingUrl} target="_blank" rel="noopener noreferrer" className="btn-primary mt-4">
                  Track your package
                  <NewTabNote />
                </a>
              ) : null}
            </div>
          ) : (
            <p className="mt-4 text-body text-stone">
              We will email your tracking number as soon as your order ships.
            </p>
          )}
        </section>

        <h2 className="heading-serif mt-12 text-h3 sm:text-h2">Items</h2>
        <ul className="mt-4 divide-y divide-line border-y border-b-line border-t-olive">
          {items.map((item, index) => {
            // A variant can be on two lines (a free bandana and the same one at full price): one review link is enough.
            const firstOfVariant = items.findIndex((other) => other.variantId === item.variantId) === index;
            const target = item.variantId && firstOfVariant ? reviewTargets?.get(item.variantId) : undefined;
            return (
              <li key={item.id} className="flex items-start gap-4 py-4">
                <div className="photo-frame h-20 w-20 shrink-0">
                  {item.image ? (
                    // eslint-disable-next-line @next/next/no-img-element -- already-resized 400px WebP from our CDN
                    <img
                      src={item.image.url}
                      alt="" // the product name beside it names the item
                      width={80}
                      height={80}
                      loading="lazy"
                    />
                  ) : null}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-moss">{item.productName}</p>
                  <p className="text-small text-stone">{item.variantLabel}</p>
                  {isFreeBandanaLine(item) ? <p className="text-small text-olive">{FREE_BANDANA_LABEL}</p> : null}
                  <p className="text-small text-stone">Qty {item.quantity}</p>
                  {target ? (
                    <Link
                      href={`/products/${target.slug}#write-review`}
                      className="mt-1 inline-flex min-h-11 items-center text-small link-inline"
                    >
                      {target.status ? reviewLinkLabel[target.status] : "Write a review"}
                    </Link>
                  ) : null}
                </div>
                <p className="text-small text-moss">{formatPrice(item.unitPriceCents * item.quantity)}</p>
              </li>
            );
          })}
        </ul>

        <dl className="mt-6 space-y-2 text-small sm:ml-auto sm:max-w-xs">
          {totals.slice(0, -1).map(([label, value]) => (
            <div key={label} className="flex justify-between text-stone">
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
          <div className="flex justify-between border-t border-line pt-3 text-moss">
            <dt>{grandTotal[0]}</dt>
            <dd>{grandTotal[1]}</dd>
          </div>
        </dl>

        {thankYou ? (
          <section aria-labelledby="thank-you-code" className="mt-12 border border-line bg-oat p-6">
            <h2 id="thank-you-code" className="heading-serif text-h4">
              Your thank-you code
            </h2>
            <p className="mt-2 text-small text-moss">{thankYou.value}</p>
            <p className="mt-2 break-all text-[22px] tracking-[0.08em] tabular-nums text-moss">{thankYou.code}</p>
            <p className="mt-2 text-small text-moss">{thankYou.note}</p>
          </section>
        ) : null}

        <section aria-labelledby="ship-to" className="mt-12 border-t border-olive pt-6">
          <h2 id="ship-to" className="heading-serif text-h3 sm:text-h2">
            Shipping address
          </h2>
          {address.length > 0 ? (
            <address className="mt-4 text-body not-italic text-stone">
              {address.map((line, index) => (
                <span key={index} className="block">
                  {line}
                </span>
              ))}
            </address>
          ) : (
            <p className="mt-4 text-body text-stone">Not available.</p>
          )}
        </section>

        <p className="mt-12 text-body text-stone">
          Need help with this order?{" "}
          <Link
            href={contactPath({ order: orderNumber(order) })}
            className="link-inline"
          >
            Contact us
          </Link>
          .
        </p>
      </div>
      </div>
    </>
  );
}
