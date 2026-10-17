import { formatOrderDate } from "@/app/account/format";
import { ActionForm } from "@/components/admin/orders/action-form";
import { ReturnForm } from "@/components/admin/orders/return-form";
import { formatPrice } from "@/lib/catalog/format";
import type { Order, OrderItem, ReturnLabel } from "@/lib/db";
import { safeHttpUrl } from "@/lib/orders/display";
import {
  emailReturnLabelAction,
  finishReturnAction,
  finishReturnLabelAction,
  recordReturnAction,
  resendReturnEmailAction,
  resendReturnLabelEmailAction,
} from "@/lib/returns/actions";
import { RETURN_REASON_LABELS, RETURN_RESOLUTION_LABELS } from "@/lib/returns/reasons";
import { summarizeReturns, type ReturnRow } from "@/lib/returns/service";
import { stripeDashboardUrl } from "@/lib/stripe-dashboard";

const link =
  "rounded underline hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-700";

/**
 * The Returns part of the admin order page: the form to record a return, then every return so far.
 * `returned` is units already in a return per order item; `requestId` is fresh for each page render.
 */
export function ReturnsSection({
  order,
  items,
  rows,
  returned,
  requestId,
  labels,
  labelRequestId,
}: {
  order: Order;
  items: OrderItem[];
  rows: ReturnRow[];
  returned: Map<number, number>;
  requestId: string;
  labels: ReturnLabel[];
  labelRequestId: string;
}) {
  const { paidBackCents, shippingRefunded } = summarizeReturns(rows);

  let blocked: string | null = null;
  if (order.paymentStatus === "refunded") blocked = "This order has already been refunded in full.";
  else if (order.fulfillmentStatus !== "shipped") {
    blocked = "A return can be recorded once the order has shipped.";
  }

  return (
    <section aria-labelledby="returns" className="mt-8 rounded-lg border border-line p-4">
      <h2 id="returns" className="text-lg font-semibold text-ink-900">
        Returns
      </h2>
      <p className="mt-2 text-sm text-ink-600">
        Changed their mind (unworn, unwashed, tags on, within 30 days of delivery): store credit, and they pay
        the return postage. Our mistake (damaged or wrong item): they email photos showing the tag, we send a
        prepaid label, then a replacement or a refund to their card.
      </p>

      {blocked ? (
        <p className="mt-3 text-sm text-ink-900">{blocked}</p>
      ) : (
        <ReturnForm
          action={recordReturnAction}
          orderId={order.id}
          requestId={requestId}
          order={{
            discountCents: order.discountCents,
            shippingCents: order.shippingCents,
            taxCents: order.taxCents,
            totalCents: order.totalCents,
          }}
          customerEmail={order.email}
          alreadyPaidBackCents={paidBackCents}
          shippingRefunded={shippingRefunded}
          lines={items.map((item) => ({
            id: item.id,
            productName: item.productName,
            variantLabel: item.variantLabel,
            sku: item.sku,
            unitPriceCents: item.unitPriceCents,
            quantity: item.quantity,
            returned: returned.get(item.id) ?? 0,
          }))}
        />
      )}

      <h3 className="mt-6 text-sm font-semibold text-ink-900">Prepaid return label (our mistakes only)</h3>
      <p className="mt-1 text-sm text-ink-600">
        For a damaged or wrong item, after the customer has emailed photos showing the tag. Say what is coming
        back: the site picks the smallest package that holds it, buys a return label and emails it to{" "}
        {order.email}. Postage is only charged if the label is used. Then record the return above when the item
        arrives.
      </p>
      {order.fulfillmentStatus === "shipped" ? (
        <ActionForm
          action={emailReturnLabelAction}
          label="Email a prepaid return label"
          pendingLabel="Buying label..."
          confirmText={`Buy a prepaid return label and email it to ${order.email}?`}
          className="mt-3"
        >
          <input type="hidden" name="orderId" value={order.id} />
          <input type="hidden" name="requestId" value={labelRequestId} />
          <fieldset className="mb-3 space-y-2">
            <legend className="text-sm font-medium text-ink-900">What is coming back?</legend>
            {items.map((item) => (
              <label key={item.id} className="flex items-center gap-3 text-sm text-ink-900">
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={4}
                  name={`qty_${item.id}`}
                  defaultValue={item.quantity}
                  aria-label={`Number of ${item.productName} (${item.variantLabel}) coming back`}
                  className="w-20 rounded-md border border-line bg-cream-100 px-2 py-1.5"
                />
                <span>
                  of {item.quantity} &middot; {item.productName} ({item.variantLabel})
                </span>
              </label>
            ))}
          </fieldset>
        </ActionForm>
      ) : (
        <p className="mt-2 text-sm text-ink-900">A return label can be sent once the order has shipped.</p>
      )}
      {labels.length > 0 ? (
        <ul className="mt-3 divide-y divide-line border-y border-line">
          {labels.map((label) => {
            const labelUrl = safeHttpUrl(label.labelUrl);
            const trackingUrl = safeHttpUrl(label.trackingUrl);
            return (
              <li key={label.id} className="py-3 text-sm text-ink-900">
                <p className="font-medium">
                  Return label {label.id} &middot; {formatOrderDate(label.createdAt)}
                  {label.carrier ? ` · ${label.carrier} ${label.service ?? ""}` : ""}
                  {label.costCents != null ? ` · ${formatPrice(label.costCents)} if used` : ""}
                </p>
                {labelUrl ? (
                  <p className="mt-1 flex flex-wrap gap-x-6 gap-y-1">
                    <a href={labelUrl} target="_blank" rel="noopener noreferrer" className={link}>
                      Open label
                    </a>
                    {trackingUrl ? (
                      <a href={trackingUrl} target="_blank" rel="noopener noreferrer" className={link}>
                        Tracking {label.trackingNumber}
                      </a>
                    ) : label.trackingNumber ? (
                      <span>Tracking {label.trackingNumber}</span>
                    ) : null}
                  </p>
                ) : null}
                {labelUrl ? (
                  <>
                    <p className="mt-1 text-ink-600">
                      {label.emailSentAt
                        ? `Customer emailed ${formatOrderDate(label.emailSentAt)}.`
                        : "The customer has NOT been emailed yet."}
                    </p>
                    <ActionForm
                      action={resendReturnLabelEmailAction}
                      label={label.emailSentAt ? "Resend email" : "Send email"}
                      pendingLabel="Sending..."
                      className="mt-2"
                    >
                      <input type="hidden" name="labelId" value={label.id} />
                    </ActionForm>
                  </>
                ) : (
                  <div className="mt-2 rounded-md border border-amber-400 bg-amber-50 p-3">
                    <p className="font-medium">Not finished</p>
                    <p className="mt-1">
                      This label has not been bought yet, or is still being created. If one was already bought,
                      trying again will not buy another.
                    </p>
                    <ActionForm
                      action={finishReturnLabelAction}
                      label="Try again"
                      pendingLabel="Trying..."
                      variant="primary"
                      className="mt-2"
                    >
                      <input type="hidden" name="labelId" value={label.id} />
                    </ActionForm>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}

      <h3 className="mt-6 text-sm font-semibold text-ink-900">Returns so far</h3>
      {rows.length === 0 ? (
        <p className="mt-1 text-sm text-ink-600">No returns on this order.</p>
      ) : (
        <ul className="mt-2 divide-y divide-line border-y border-line">
          {rows.map((row) => (
            <li key={row.id} className="py-3 text-sm text-ink-900">
              <p className="font-medium">
                Return {row.id} &middot; {formatOrderDate(row.createdAt)} &middot;{" "}
                {RETURN_REASON_LABELS[row.reason]}
              </p>
              <p className="mt-1">{row.items.map((i) => `${i.quantity} x ${i.productName} (${i.variantLabel})`).join(", ")}</p>
              <p className="mt-1">
                {RETURN_RESOLUTION_LABELS[row.resolution]}: <strong>{formatPrice(row.totalCents)}</strong>
                <span className="text-ink-600">
                  {" "}
                  (items {formatPrice(row.itemCents)}
                  {row.discountCents > 0 ? `, discount -${formatPrice(row.discountCents)}` : ""}, tax{" "}
                  {formatPrice(row.taxCents)}
                  {row.shippingCents > 0 ? `, shipping ${formatPrice(row.shippingCents)}` : ""})
                </span>
              </p>
              {row.code ? (
                <p className="mt-1">
                  Code: <span className="font-mono font-medium">{row.code}</span>
                </p>
              ) : null}
              {row.stripeRefundId ? (
                <p className="mt-1">
                  <a
                    href={stripeDashboardUrl(`refunds/${encodeURIComponent(row.stripeRefundId)}`)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={link}
                  >
                    Refund {row.stripeRefundId} in Stripe
                  </a>
                </p>
              ) : null}
              <p className="mt-1 text-ink-600">
                {row.restock ? (row.restocked ? "Put back in stock." : "Will go back in stock when finished.") : "Not put back in stock."}{" "}
                By {row.adminEmail}.{row.note ? ` Note: ${row.note}` : ""}
              </p>
              {row.completedAt ? (
                <>
                  <p className="mt-1 text-ink-600">
                    {row.emailSentAt ? `Customer emailed ${formatOrderDate(row.emailSentAt)}.` : "The customer has NOT been emailed yet."}
                  </p>
                  <ActionForm
                    action={resendReturnEmailAction}
                    label={row.emailSentAt ? "Resend email" : "Send email"}
                    pendingLabel="Sending..."
                    className="mt-2"
                  >
                    <input type="hidden" name="returnId" value={row.id} />
                  </ActionForm>
                </>
              ) : (
                <div className="mt-2 rounded-md border border-amber-400 bg-amber-50 p-3">
                  <p className="font-medium">Not finished</p>
                  <p className="mt-1">
                    This return is saved, and its items are set aside, but the{" "}
                    {row.resolution === "store_credit" ? "store credit" : "refund"} has not been completed. Nothing
                    has been given to the customer and no stock has changed yet.
                  </p>
                  <ActionForm
                    action={finishReturnAction}
                    label="Try again"
                    pendingLabel="Trying..."
                    variant="primary"
                    className="mt-2"
                  >
                    <input type="hidden" name="returnId" value={row.id} />
                  </ActionForm>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
