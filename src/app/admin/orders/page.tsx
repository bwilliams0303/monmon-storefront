import type { Metadata } from "next";
import Link from "next/link";
import { formatOrderDate } from "@/app/account/format";
import { OrdersTable } from "@/components/admin/orders/list/orders-table";
import type { ListRow, PresetOption } from "@/components/admin/orders/list/helpers";
import { listOrders } from "@/lib/admin/orders/queries";
import { orderListQuerySchema, type OrderFilter } from "@/lib/admin/orders/schemas";
import { requireAdmin } from "@/lib/auth/dal";
import { formatPrice } from "@/lib/catalog/format";
import { getDb } from "@/lib/db";
import { orderNumber } from "@/lib/email/templates";

export const metadata: Metadata = { title: "Orders" };

const FILTERS: { value: OrderFilter; label: string }[] = [
  { value: "attention", label: "Needs attention" },
  { value: "to-ship", label: "To ship" },
  { value: "on-hold", label: "On hold" },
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
  const { rows, hasNext, presets } = await listOrders(getDb(), filter, page);

  const listRows: ListRow[] = rows.map((order) => ({
    id: order.id,
    number: orderNumber(order),
    placed: formatOrderDate(order.createdAt),
    customer: order.customerName ?? order.email,
    items: order.itemCount,
    total: formatPrice(order.totalCents),
    paymentStatus: order.paymentStatus,
    fulfillmentStatus: order.fulfillmentStatus,
    shipping: order.shippingRateName,
    packagePresetId: order.packagePresetId,
    packageName: order.packageName,
    hasLabel: order.hasLabel,
    needsAttention: order.needsAttention,
  }));
  const options: PresetOption[] = presets.map((preset) => ({
    id: preset.id,
    name: preset.name,
    description: `${preset.lengthIn} x ${preset.widthIn} x ${preset.heightIn} in, ${preset.weightOz} oz`,
    isDefault: preset.isDefault,
  }));

  const link =
    "rounded underline hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900";

  return (
    <div className="mx-auto max-w-7xl">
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

      {listRows.length === 0 ? (
        <p className="mt-8 text-neutral-700">No orders here.</p>
      ) : (
        <OrdersTable key={`${filter}-${page}`} rows={listRows} presets={options} />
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
