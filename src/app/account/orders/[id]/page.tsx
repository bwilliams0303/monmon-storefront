import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { OrderDetail } from "@/components/order-detail";
import { requireCustomer } from "@/lib/auth/dal";
import { getCustomerOrder } from "@/lib/auth/orders";
import { getDb } from "@/lib/db";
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
  const found = await getCustomerOrder(getDb(), customer.id, id);
  if (!found) notFound();
  const { order } = found;
  const [items, reviewTargets] = await Promise.all([
    attachItemImages(getDb(), found.items),
    getReviewTargets(getDb(), customer.id, order),
  ]);

  return (
    <OrderDetail order={order} items={items} reviewTargets={reviewTargets}>
      <Link
        href="/account"
        className="mt-4 inline-block text-sm text-ink-600 underline hover:text-ink-900"
      >
        All orders
      </Link>
    </OrderDetail>
  );
}
