import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatOrderDate } from "@/app/account/format";
import { ActionForm } from "@/components/admin/orders/action-form";
import { ReturnsSection } from "@/components/admin/orders/returns-section";
import {
  buyLabelAction,
  resendShippedEmailAction,
  resolveAttentionAction,
  setActualWeightAction,
  setFulfillmentStatusAction,
  setOrderPackageAction,
} from "@/lib/admin/orders/actions";
import { listPackages } from "@/lib/admin/orders/packages";
import { getOrderForAdmin } from "@/lib/admin/orders/queries";
import { requireAdmin } from "@/lib/auth/dal";
import { formatPrice } from "@/lib/catalog/format";
import { getDb } from "@/lib/db";
import { orderNumber } from "@/lib/email/templates";
import {
  FULFILLMENT_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  canBuyLabel,
  canTransitionFulfillment,
} from "@/lib/orders/status";
import { listReturnLabels } from "@/lib/returns/label";
import { loadOrderLines } from "@/lib/shipping/order-items";
import {
  explainRecommendation,
  fitsPackage,
  formatWeight,
  missingMeasurements,
  recommendPackage,
  resolveShipment,
} from "@/lib/shipping/recommend";
import { listReturns, returnedQuantities } from "@/lib/returns/service";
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
  "rounded underline hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-700";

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
  const returnRows = await listReturns(db, orderId);
  const returnedUnits = await returnedQuantities(db, orderId);
  const returnLabelRows = await listReturnLabels(db, orderId);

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
  const lines = (await loadOrderLines(db, [orderId])).get(orderId) ?? [];
  const recommendation = recommendPackage(lines, presets);
  const shipment = resolveShipment({
    items: lines,
    presets,
    chosenPresetId: order.packagePresetId,
    actualWeightOz: order.actualWeightOz,
  });
  const weightByItem = new Map(lines.map((line) => [line.orderItemId, line.weightOz]));
  const itemWeight = (itemId: number) => {
    const weight = weightByItem.get(itemId);
    return weight === null || weight === undefined ? "No weight saved" : `${formatWeight(weight)} each`;
  };
  const chosenPreset = presets.find((preset) => preset.id === order.packagePresetId) ?? null;
  const labelCheck = canBuyLabel(order);

  const totals: [string, string][] = [["Subtotal", formatPrice(order.subtotalCents)]];
  if (order.discountCents > 0) totals.push(["Discount", `-${formatPrice(order.discountCents)}`]);
  totals.push(
    [order.shippingRateName ? `Shipping (${order.shippingRateName})` : "Shipping", formatPrice(order.shippingCents)],
    ["Tax", formatPrice(order.taxCents)],
  );

  const statusChanges = (
    [
      {
        to: "on_hold",
        label: "Put on hold",
        confirm: undefined,
      },
      {
        to: "unfulfilled",
        label: order.fulfillmentStatus === "on_hold" ? "Take off hold" : "Mark as not shipped",
        confirm: undefined,
      },
      {
        to: "shipped",
        label: "Mark shipped (no label)",
        confirm:
          "Mark this order as shipped without a label? This does not buy postage and does not email the customer.",
      },
    ] as const
  ).filter((change) => canTransitionFulfillment(order, change.to).ok);

  const labelAlreadyBought = order.fulfillmentStatus === "unfulfilled" && order.shippoTransactionId;
  const describePreset = (preset: (typeof presets)[number]) =>
    `${preset.name} (${preset.lengthIn} x ${preset.widthIn} x ${preset.heightIn} in, ${preset.weightOz} oz empty${
      preset.maxContentsOz === null ? "" : `, holds up to ${preset.maxContentsOz} oz`
    })`;
  // A package picked by hand that the items do not fit (only known when every item has its measurements).
  const overloaded =
    chosenPreset !== null &&
    missingMeasurements(lines).length === 0 &&
    !fitsPackage(lines, chosenPreset);

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/admin/orders" className={`text-sm text-ink-600 ${link}`}>
        All orders
      </Link>
      <h1 className="mt-3 heading-serif text-3xl">Order {orderNumber(order)}</h1>
      <p className="mt-1 text-ink-600">
        Placed {formatOrderDate(order.createdAt)} &middot; {order.customerName ?? "Unknown name"}{" "}
        &middot; {order.email}
      </p>
      <p className="mt-2 flex flex-wrap gap-2 text-sm">
        <span className="rounded-full border border-line px-3 py-0.5 text-ink-900">
          Payment: {PAYMENT_STATUS_LABELS[order.paymentStatus]}
        </span>
        <span className="rounded-full border border-line px-3 py-0.5 text-ink-900">
          Fulfillment: {FULFILLMENT_STATUS_LABELS[order.fulfillmentStatus]}
        </span>
      </p>

      {order.attentionReason ? (
        <section
          aria-labelledby="attention"
          className={`mt-6 rounded-lg border p-4 ${order.needsAttention ? "border-red-700 bg-red-50" : "border-line bg-cream-300"}`}
        >
          <h2 id="attention" className="text-sm font-semibold text-ink-900">
            {order.needsAttention ? "Needs attention" : "Was flagged (resolved)"}
          </h2>
          <p className="mt-1 text-sm text-ink-900">{order.attentionReason}</p>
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

      <section aria-labelledby="fulfilment" className="mt-6 rounded-lg border border-line p-4">
        <h2 id="fulfilment" className="text-lg font-semibold text-ink-900">
          Shipping label
        </h2>

        {order.fulfillmentStatus === "unfulfilled" && labelCheck.ok ? (
          <>
            {labelAlreadyBought ? (
              <p className="mt-2 text-sm text-ink-900">
                A label was already bought for this order but it did not finish. Click the button to
                finish it; you will not be charged again.
              </p>
            ) : (
              <p className="mt-2 text-sm text-ink-900">
                Customer chose: {order.shippingRateName ?? "standard shipping"}. The cheapest USPS
                label is bought automatically (UPS only if USPS has no rate).
              </p>
            )}
            {labelAlreadyBought ? null : (
              <>
                <div className="mt-4 rounded-md border border-line bg-cream-300 p-3 text-sm text-ink-900">
                  {recommendation.status === "ok" ? (
                    <>
                      <p>
                        Recommended: <strong>{explainRecommendation(recommendation)}</strong>.
                      </p>
                      <p className="mt-1">
                        Label weight: contents {recommendation.contentsOz} oz + package{" "}
                        {recommendation.preset.weightOz} oz + 1 oz ={" "}
                        <strong>{formatWeight(recommendation.labelWeightOz)}</strong> (
                        {recommendation.labelWeightOz} oz).
                      </p>
                    </>
                  ) : recommendation.status === "needs_splitting" ? (
                    <p>
                      <strong>Needs splitting.</strong> The items ({formatWeight(recommendation.contentsOz)}, about{" "}
                      {Math.round(recommendation.itemVolumeIn3)} in³) do not fit any package. Ship it in two
                      parcels, or pick a package by hand below.
                    </p>
                  ) : recommendation.status === "missing_measurements" ? (
                    <p>
                      <strong>Missing item size or weight.</strong> Nothing is saved for{" "}
                      {recommendation.missing.join(", ")}. Add the weight and folded size on the product page, or
                      pick a package below and type the weight from a scale.
                    </p>
                  ) : (
                    <p>
                      <strong>No package to recommend.</strong> Add a package size on the Packages page, or
                      pick one by hand below.
                    </p>
                  )}
                </div>
                <ActionForm
                  action={setOrderPackageAction}
                  label="Save package"
                  pendingLabel="Saving..."
                  className="mt-4"
                >
                  <input type="hidden" name="orderId" value={order.id} />
                  <label htmlFor="packageId" className="block text-sm font-medium text-ink-900">
                    Package size
                  </label>
                  <select
                    id="packageId"
                    name="packageId"
                    defaultValue={order.packagePresetId ?? ""}
                    className="mb-3 mt-1 block w-full max-w-sm rounded-md border border-line bg-cream-100 px-3 py-2 text-base"
                  >
                    <option value="">
                      Recommended{recommendation.status === "ok" ? `: ${recommendation.preset.name}` : ""}
                    </option>
                    {presets.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {describePreset(preset)}
                      </option>
                    ))}
                  </select>
                </ActionForm>
                {overloaded && chosenPreset ? (
                  <p role="alert" className="mb-3 text-sm font-medium text-red-700">
                    Careful: the items may not fit in {chosenPreset.name} (by size or weight). The label will
                    still use it because you picked it.
                  </p>
                ) : null}

                <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-2">
                  <ActionForm
                    action={setActualWeightAction}
                    label="Save weight"
                    pendingLabel="Saving..."
                  >
                    <input type="hidden" name="orderId" value={order.id} />
                    <label htmlFor="weightOz" className="block text-sm font-medium text-ink-900">
                      Actual weight (oz)
                    </label>
                    <input
                      id="weightOz"
                      name="weightOz"
                      inputMode="decimal"
                      maxLength={8}
                      defaultValue={order.actualWeightOz ?? undefined}
                      aria-describedby="weightOz-hint"
                      className="mb-1 mt-1 block w-40 rounded-md border border-line bg-cream-100 px-3 py-2 text-base"
                    />
                    <p id="weightOz-hint" className="mb-3 text-xs text-ink-600">
                      Optional. The whole packed parcel on a scale. Leave it blank to use the calculated
                      weight.
                    </p>
                  </ActionForm>
                  {order.actualWeightOz !== null ? (
                    <ActionForm action={setActualWeightAction} label="Clear weight" pendingLabel="Clearing...">
                      <input type="hidden" name="orderId" value={order.id} />
                      <input type="hidden" name="weightOz" value="" />
                    </ActionForm>
                  ) : null}
                </div>

                <p className="mt-4 text-sm text-ink-900">
                  {shipment.ok ? (
                    <>
                      The label will use: <strong>{shipment.preset.name}</strong>,{" "}
                      <strong>{formatWeight(shipment.weightOz)}</strong>
                      {shipment.weightFromScale ? " (weight from your scale)" : ""}. Save a different package or
                      weight before buying to change it.
                    </>
                  ) : (
                    <span role="alert" className="font-medium text-red-700">
                      A label cannot be bought yet. {shipment.message}
                    </span>
                  )}
                </p>
              </>
            )}
            {presets.length === 0 && !labelAlreadyBought ? (
              <p className="mt-3 text-sm text-ink-900">
                Add a package size first on the{" "}
                <Link href="/admin/packages" className={link}>
                  Packages page
                </Link>
                .
              </p>
            ) : !labelAlreadyBought && !shipment.ok ? null : (
              <ActionForm
                action={buyLabelAction}
                label={labelAlreadyBought ? "Finish label" : "Buy label"}
                pendingLabel="Buying label..."
                variant="primary"
                className="mt-4"
              >
                <input type="hidden" name="orderId" value={order.id} />
              </ActionForm>
            )}
          </>
        ) : order.fulfillmentStatus === "shipped" ? (
          <>
            <p className="mt-2 text-sm text-ink-900">
              {order.shippoTransactionId ? (
                <>
                  {order.labelCarrier} {order.labelService}
                  {order.labelCostCents != null ? ` (label cost ${formatPrice(order.labelCostCents)})` : ""}
                </>
              ) : (
                "Shipped without a label"
              )}
              {order.shippedAt ? `, shipped ${formatOrderDate(order.shippedAt)}` : ""}.
            </p>
            <p className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-base">
              {labelUrl ? (
                <a href={labelUrl} target="_blank" rel="noopener noreferrer" className={`font-semibold text-ink-900 ${link}`}>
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
            {order.shippoTransactionId ? (
              <>
                <p className="mt-3 text-sm text-ink-600">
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
            ) : null}
          </>
        ) : (
          <p className="mt-2 text-sm text-ink-900">
            {labelCheck.ok ? "No label can be bought for this order." : labelCheck.reason}
          </p>
        )}
      </section>

      {statusChanges.length > 0 ? (
        <section aria-labelledby="status" className="mt-6 rounded-lg border border-line p-4">
          <h2 id="status" className="text-lg font-semibold text-ink-900">
            Fulfillment status
          </h2>
          <p className="mt-2 text-sm text-ink-900">
            Now: {FULFILLMENT_STATUS_LABELS[order.fulfillmentStatus]}. These buttons never buy postage
            or email the customer.
          </p>
          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
            {statusChanges.map((change) => (
              <ActionForm
                key={change.to}
                action={setFulfillmentStatusAction}
                label={change.label}
                pendingLabel="Saving..."
                confirmText={change.confirm}
              >
                <input type="hidden" name="orderId" value={order.id} />
                <input type="hidden" name="to" value={change.to} />
              </ActionForm>
            ))}
          </div>
        </section>
      ) : null}

      <ul className="mt-6 divide-y divide-line border-y border-line">
        {items.map((item) => (
          <li key={item.id} className="flex items-start justify-between gap-4 py-4">
            <div>
              <p className="font-medium text-ink-900">{item.productName}</p>
              <p className="text-sm text-ink-600">{item.variantLabel}</p>
              <p className="text-sm text-ink-600">
                SKU {item.sku} &middot; Qty {item.quantity} &middot;{" "}
                {itemWeight(item.id)}
              </p>
            </div>
            <p className="text-sm font-medium text-ink-900">
              {formatPrice(item.unitPriceCents * item.quantity)}
            </p>
          </li>
        ))}
      </ul>

      {order.discountCode ? (
        <p className="mt-4 text-right text-sm text-ink-900">
          Discount code: <span className="font-mono font-medium">{order.discountCode}</span>
        </p>
      ) : null}
      <dl className="mt-4 ml-auto max-w-xs space-y-1 text-sm">
        {totals.map(([label, value]) => (
          <div key={label} className="flex justify-between text-ink-600">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
        <div className="flex justify-between border-t border-line pt-2 font-semibold text-ink-900">
          <dt>Total</dt>
          <dd>{formatPrice(order.totalCents)}</dd>
        </div>
      </dl>

      <ReturnsSection
        order={order}
        items={items}
        rows={returnRows}
        returned={returnedUnits}
        requestId={crypto.randomUUID()}
        labels={returnLabelRows}
        labelRequestId={crypto.randomUUID()}
      />

      <div className="mt-8 grid gap-6 sm:grid-cols-2">
        <section aria-labelledby="ship-to">
          <h2 id="ship-to" className="text-sm font-semibold text-ink-900">
            Shipping address
          </h2>
          {addressLines.length > 0 ? (
            <address className="mt-1 text-sm not-italic text-ink-600">
              {addressLines.map((line, index) => (
                <span key={index} className="block">
                  {line}
                </span>
              ))}
            </address>
          ) : (
            <p className="mt-1 text-sm text-ink-600">Not available.</p>
          )}
        </section>
        <section aria-labelledby="payment">
          <h2 id="payment" className="text-sm font-semibold text-ink-900">
            Payment
          </h2>
          {order.stripePaymentIntentId ? (
            <p className="mt-1 text-sm text-ink-600">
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
            <p className="mt-1 text-sm text-ink-600">No payment on record.</p>
          )}
        </section>
      </div>
    </div>
  );
}
