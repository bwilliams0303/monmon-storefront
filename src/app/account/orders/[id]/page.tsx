import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CancelOrder } from "@/components/cancel-order";
import { OrderDetail } from "@/components/order-detail";
import { requireCustomer } from "@/lib/auth/dal";
import { getCustomerOrder } from "@/lib/auth/orders";
import { formatPrice } from "@/lib/catalog/format";
import { getDb } from "@/lib/db";
import { getCancelState } from "@/lib/orders/cancel";
import { formatMoment } from "@/lib/orders/cancel-window";
import { getThankYouView } from "@/lib/orders/thank-you";
import { attachItemImages } from "@/lib/orders/view";
import { getReviewTargets } from "@/lib/reviews/service";

export const metadata: Metadata = {
  title: "Order details",
  robots: { index: false, follow: false },
};

export default async function OrderDetailPage(props: PageProps<"/account/orders/[id]">) {
  const { id } = await props.params;
  const { customer } = await requireCustomer(`/account/orders/${encodeURIComponent(id)}`);

  // Someone else's order and a missing order look the same: 404.
  const db = getDb();
  const found = await getCustomerOrder(db, customer.id, id);
  if (!found) notFound();
  const { order } = found;
  const [items, reviewTargets, cancel, thankYou] = await Promise.all([
    attachItemImages(db, found.items),
    getReviewTargets(db, customer.id, order),
    getCancelState(db, order),
    getThankYouView(db, order.id),
  ]);

  return (
    <OrderDetail order={order} items={items} reviewTargets={reviewTargets} thankYou={thankYou}>
      <Link
        href="/account"
        className="mt-4 inline-block text-sm text-ink-600 underline hover:text-ink-900"
      >
        All orders
      </Link>
      {/* The only place an order can be canceled: email, then account, then this order. */}
      {cancel.canCancel ? (
        <CancelOrder
          target={{ kind: "account", orderId: order.id }}
          remainingMs={cancel.remainingMs}
          untilText={formatMoment(cancel.deadline, new Date())}
          totalText={formatPrice(order.totalCents)}
        />
      ) : cancel.note ? (
        <p className="mt-6 border border-line bg-cream-200 p-4 text-sm text-ink-900">{cancel.note}</p>
      ) : null}
    </OrderDetail>
  );
}
