import type { Metadata } from "next";
import Link from "next/link";
import { requireCustomer } from "@/lib/auth/dal";
import { listCustomerOrders } from "@/lib/auth/orders";
import { formatPrice } from "@/lib/catalog/format";
import { getDb } from "@/lib/db";
import { orderNumber } from "@/lib/email/templates";
import { listCustomerStoreCredit } from "@/lib/returns/credit";
import { formatOrderDate, orderStatusLabel } from "./format";

export const metadata: Metadata = {
  title: "Your account",
  robots: { index: false, follow: false },
};

const linkClass = "text-sage-700 underline underline-offset-2 hover:text-ink-900";

export default async function AccountPage() {
  const { session, customer } = await requireCustomer("/account");
  const orders = await listCustomerOrders(getDb(), customer.id);
  const credit = await listCustomerStoreCredit(getDb(), customer.id);

  return (
    <div className="mx-auto max-w-3xl">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="heading-serif text-3xl">Your account</h1>
          <p className="mt-2 text-ink-600">
            Signed in as <span className="text-ink-900">{session.email}</span>
          </p>
        </div>
        {/* POST (not a link) so prefetching can never sign anyone out. */}
        <form action="/auth/logout" method="post">
          <button type="submit" className="btn-secondary">
            Sign out
          </button>
        </form>
      </div>

      <h2 className="label-caps mt-12">Store credit</h2>
      {credit.length === 0 ? (
        <p className="mt-4 text-ink-600">
          No store credit right now. Store credit from a return appears here, and is also emailed to you.
        </p>
      ) : (
        <>
          <ul className="mt-4 divide-y divide-line border-y border-line">
            {credit.map((item) => (
              <li key={item.code} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-2 py-4">
                <span className="font-mono text-ink-900">{item.code}</span>
                <span className="text-sm text-ink-600">From order MM-{item.orderId}</span>
                <span className="text-sm text-ink-900">{formatPrice(item.amountCents)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-ink-600">
            Type a code into the promotion code box at checkout. It never expires and works for one checkout; if
            your order costs less than the code, we email you a new code for the rest. Treat codes like cash.
          </p>
        </>
      )}

      <h2 className="label-caps mt-12">Orders</h2>
      {orders.length === 0 ? (
        <p className="mt-4 text-ink-600">
          No orders yet.{" "}
          <Link href="/collections/all" className={linkClass}>
            Start shopping
          </Link>
          . Orders placed as a guest with this email address appear here once you sign in
          with that address.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-line border-y border-line">
          {orders.map((order) => (
            <li key={order.id}>
              <Link
                href={`/account/orders/${order.id}`}
                className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-2 py-4 hover:bg-cream-200"
              >
                <span className="text-ink-900">{orderNumber(order)}</span>
                <span className="text-sm text-ink-600">{formatOrderDate(order.createdAt)}</span>
                <span className="bg-cream-300 px-2 py-0.5 text-sm text-ink-900">
                  {orderStatusLabel(order)}
                </span>
                <span className="text-sm text-ink-900">{formatPrice(order.totalCents)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
