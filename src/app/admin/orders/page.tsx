import type { Metadata } from "next";
import Link from "next/link";
import { formatOrderDate } from "@/app/account/format";
import { listOrders } from "@/lib/admin/orders/queries";
import { orderListQuerySchema, type OrderFilter } from "@/lib/admin/orders/schemas";
import { requireAdmin } from "@/lib/auth/dal";
import { formatPrice } from "@/lib/catalog/format";
import { getDb } from "@/lib/db";
import { orderNumber } from "@/lib/email/templates";
import { FULFILLMENT_STATUS_LABELS, PAYMENT_STATUS_LABELS } from "@/lib/orders/status";

export const metadata: Metadata = { title: "Orders" };

const FILTERS: { value: OrderFilter; label: string }[] = [
  { value: "attention", label: "Needs attention" },
  { value: "to-ship", label: "To ship" },
  { value: "shipped", label: "Shipped" },
  { value: "refunded", label: "Refunded" },
  { value: "all", label: "All" },
];

function href(filter: OrderFilter, page: number) {
  const params = new URLSearchParams({ filter });
  if (page > 1) params.set("page", String(page));
  return `/admin/orders?${params}`;
}

export default async function AdminOrdersPage(props: PageProps<"/admin/orders">) {
  await requireAdmin("/admin/orders");
  const raw = await props.searchParams;
  const { filter, page } = orderListQuerySchema.parse({
    filter: typeof raw.filter === "string" ? raw.filter : undefined,
    page: typeof raw.page === "string" ? raw.page : undefined,
  });
  const { rows, hasNext } = await listOrders(getDb(), filter, page);

  const link =
    "rounded underline hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900";

  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="text-2xl font-semibold text-neutral-900">Orders</h1>

      <nav aria-label="Order filters" className="mt-4 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Link
            key={f.value}
            href={href(f.value, 1)}
            aria-current={f.value === filter ? "page" : undefined}
            className={`rounded-full border px-4 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 ${
              f.value === filter
                ? "border-neutral-900 bg-neutral-900 text-white"
                : "border-neutral-400 text-neutral-900 hover:bg-neutral-100"
            }`}
          >
            {f.label}
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <p className="mt-8 text-neutral-700">No orders here.</p>
      ) : (
        <div className="mt-6 overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead className="border-b border-neutral-300 text-neutral-700">
              <tr>
                <th className="py-2 pr-4 font-medium">Order</th>
                <th className="py-2 pr-4 font-medium">Date</th>
                <th className="py-2 pr-4 font-medium">Customer</th>
                <th className="py-2 pr-4 text-right font-medium">Items</th>
                <th className="py-2 pr-4 text-right font-medium">Total</th>
                <th className="py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200">
              {rows.map((order) => (
                <tr key={order.id}>
                  <td className="py-3 pr-4 font-medium">
                    <Link href={`/admin/orders/${order.id}`} className={link}>
                      {orderNumber(order)}
                    </Link>
                  </td>
                  <td className="py-3 pr-4 text-neutral-700">{formatOrderDate(order.createdAt)}</td>
                  <td className="py-3 pr-4 text-neutral-700">{order.customerName ?? order.email}</td>
                  <td className="py-3 pr-4 text-right text-neutral-700">{order.itemCount}</td>
                  <td className="py-3 pr-4 text-right text-neutral-900">
                    {formatPrice(order.totalCents)}
                  </td>
                  <td className="py-3 text-neutral-900">
                    {PAYMENT_STATUS_LABELS[order.paymentStatus]} &middot;{" "}
                    {FULFILLMENT_STATUS_LABELS[order.fulfillmentStatus]}
                    {order.needsAttention ? (
                      <span className="ml-2 rounded bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800">
                        Needs attention
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-6 flex justify-between text-sm">
        {page > 1 ? (
          <Link href={href(filter, page - 1)} className={link}>
            Newer orders
          </Link>
        ) : (
          <span />
        )}
        {hasNext ? (
          <Link href={href(filter, page + 1)} className={link}>
            Older orders
          </Link>
        ) : null}
      </div>
    </div>
  );
}
