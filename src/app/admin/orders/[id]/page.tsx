import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatOrderDate, orderStatusLabel } from "@/app/account/format";
import { ActionForm } from "@/components/admin/orders/action-form";
import {
  buyLabelAction,
  resendShippedEmailAction,
  resolveAttentionAction,
} from "@/lib/admin/orders/actions";
import { listPackages } from "@/lib/admin/orders/packages";
import { getOrderForAdmin } from "@/lib/admin/orders/queries";
import { requireAdmin } from "@/lib/auth/dal";
import { formatPrice } from "@/lib/catalog/format";
import { getDb } from "@/lib/db";
import { orderNumber } from "@/lib/email/templates";
import { isStripeTestMode, stripeDashboardUrl } from "@/lib/stripe-dashboard";

export const metadata: Metadata = { title: "Order" };

function safeHttpUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

const link =
  "rounded underline hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900";

export default async function AdminOrderPage(props: PageProps<"/admin/orders/[id]">) {
  const { id } = await props.params;
  await requireAdmin(`/admin/orders/${encodeURIComponent(id)}`);

  const orderId = Number(id);
  if (!Number.isInteger(orderId) || orderId < 1) notFound();
  const db = getDb();
  const found = await getOrderForAdmin(db, orderId);
  if (!found) notFound();
  const { order, items } = found;
  const presets = await listPackages(db);

  const address = order.shippingAddress;
  const addressLines = address
    ? [
        address.name,
        address.line1,
        address.line2,
        [address.city, address.state, address.postalCode].filter(Boolean).join(", "),
        address.country,
        address.phone,
      ].filter((line): line is string => Boolean(line))
    : [];
  const trackingUrl = safeHttpUrl(order.trackingUrl);
  const labelUrl = safeHttpUrl(order.labelUrl);
  const defaultPreset = presets.find((p) => p.isDefault) ?? presets[0];

  const totals: [string, string][] = [["Subtotal", formatPrice(order.subtotalCents)]];
  if (order.discountCents > 0) totals.push(["Discount", `-${formatPrice(order.discountCents)}`]);
  totals.push(
    [order.shippingRateName ? `Shipping (${order.shippingRateName})` : "Shipping", formatPrice(order.shippingCents)],
    ["Tax", formatPrice(order.taxCents)],
  );

  const labelAlreadyBought = order.status === "paid" && order.shippoTransactionId;

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/admin/orders" className={`text-sm text-neutral-700 ${link}`}>
        All orders
      </Link>
      <h1 className="mt-3 text-2xl font-semibold text-neutral-900">Order {orderNumber(order)}</h1>
      <p className="mt-1 text-neutral-700">
        Placed {formatOrderDate(order.createdAt)} &middot; {orderStatusLabel(order.status)} &middot;{" "}
        {order.email}
      </p>

      {order.attentionReason ? (
        <section
          aria-labelledby="attention"
          className={`mt-6 rounded-lg border p-4 ${order.needsAttention ? "border-red-700 bg-red-50" : "border-neutral-300 bg-neutral-50"}`}
        >
          <h2 id="attention" className="text-sm font-semibold text-neutral-900">
            {order.needsAttention ? "Needs attention" : "Was flagged (resolved)"}
          </h2>
          <p className="mt-1 text-sm text-neutral-800">{order.attentionReason}</p>
          {order.needsAttention ? (
            <ActionForm
              action={resolveAttentionAction}
              label="Mark as resolved"
              pendingLabel="Saving..."
              className="mt-3"
            >
              <input type="hidden" name="orderId" value={order.id} />
            </ActionForm>
          ) : null}
        </section>
      ) : null}

      <section aria-labelledby="fulfilment" className="mt-6 rounded-lg border border-neutral-300 p-4">
        <h2 id="fulfilment" className="text-lg font-semibold text-neutral-900">
          Shipping label
        </h2>

        {order.status === "paid" ? (
          <>
            {labelAlreadyBought ? (
              <p className="mt-2 text-sm text-neutral-800">
                A label was already bought for this order but it did not finish. Click the button to
                finish it; you will not be charged again.
              </p>
            ) : (
              <p className="mt-2 text-sm text-neutral-800">
                Customer chose: {order.shippingRateName ?? "standard shipping"}. The cheapest USPS
                label is bought automatically.
              </p>
            )}
            {presets.length === 0 && !labelAlreadyBought ? (
              <p className="mt-3 text-sm text-neutral-800">
                Add a package size first on the{" "}
                <Link href="/admin/packages" className={link}>
                  Packages page
                </Link>
                .
              </p>
            ) : (
              <ActionForm
                action={buyLabelAction}
                label={labelAlreadyBought ? "Finish label" : "Buy label"}
                pendingLabel="Buying label..."
                variant="primary"
                className="mt-4"
              >
                <input type="hidden" name="orderId" value={order.id} />
                {labelAlreadyBought ? null : (
                  <div className="mb-4">
                    <label htmlFor="packageId" className="block text-sm font-medium text-neutral-900">
                      Package size
                    </label>
                    <select
                      id="packageId"
                      name="packageId"
                      defaultValue={defaultPreset?.id}
                      className="mt-1 block w-full max-w-sm rounded-md border border-neutral-400 bg-white px-3 py-2 text-base"
                    >
                      {presets.map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {preset.name} ({preset.lengthIn} x {preset.widthIn} x {preset.heightIn} in,{" "}
                          {preset.weightOz} oz)
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </ActionForm>
            )}
          </>
        ) : order.status === "shipped" ? (
          <>
            <p className="mt-2 text-sm text-neutral-800">
              {order.labelCarrier} {order.labelService}
              {order.labelCostCents != null ? ` (label cost ${formatPrice(order.labelCostCents)})` : ""}
              {order.shippedAt ? `, shipped ${formatOrderDate(order.shippedAt)}` : ""}.
            </p>
            <p className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-base">
              {labelUrl ? (
                <a href={labelUrl} target="_blank" rel="noopener noreferrer" className={`font-semibold text-neutral-900 ${link}`}>
                  Print label
                </a>
              ) : null}
              {trackingUrl ? (
                <a href={trackingUrl} target="_blank" rel="noopener noreferrer" className={link}>
                  Tracking {order.trackingNumber}
                </a>
              ) : order.trackingNumber ? (
                <span>Tracking {order.trackingNumber}</span>
              ) : null}
            </p>
            <p className="mt-3 text-sm text-neutral-700">
              {order.shippedEmailSentAt
                ? `Shipped email sent ${formatOrderDate(order.shippedEmailSentAt)}.`
                : "The shipped email has NOT been sent yet."}
            </p>
            <ActionForm
              action={resendShippedEmailAction}
              label={order.shippedEmailSentAt ? "Resend shipped email" : "Send shipped email"}
              pendingLabel="Sending..."
              className="mt-2"
            >
              <input type="hidden" name="orderId" value={order.id} />
            </ActionForm>
          </>
        ) : (
          <p className="mt-2 text-sm text-neutral-800">
            No label can be bought: this order is {orderStatusLabel(order.status).toLowerCase()}.
          </p>
        )}
      </section>

      <ul className="mt-6 divide-y divide-neutral-200 border-y border-neutral-200">
        {items.map((item) => (
          <li key={item.id} className="flex items-start justify-between gap-4 py-4">
            <div>
              <p className="font-medium text-neutral-900">{item.productName}</p>
              <p className="text-sm text-neutral-700">{item.variantLabel}</p>
              <p className="text-sm text-neutral-700">SKU {item.sku} &middot; Qty {item.quantity}</p>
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
        <section aria-labelledby="payment">
          <h2 id="payment" className="text-sm font-semibold text-neutral-900">
            Payment
          </h2>
          {order.stripePaymentIntentId ? (
            <p className="mt-1 text-sm text-neutral-700">
              <a
                href={stripeDashboardUrl(
                  `payments/${encodeURIComponent(order.stripePaymentIntentId)}`,
                )}
                target="_blank"
                rel="noopener noreferrer"
                className={link}
              >
                {isStripeTestMode() ? "View in Stripe (test mode)" : "View in Stripe"}
              </a>
            </p>
          ) : (
            <p className="mt-1 text-sm text-neutral-700">No payment on record.</p>
          )}
        </section>
      </div>
    </div>
  );
}
