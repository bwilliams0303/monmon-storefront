import type { Metadata } from "next";
import Link from "next/link";
import { requireCustomer } from "@/lib/auth/dal";
import { listCustomerOrders } from "@/lib/auth/orders";
import { formatPrice } from "@/lib/catalog/format";
import { getDb } from "@/lib/db";
import { orderNumber } from "@/lib/email/templates";
import { formatOrderDate, orderStatusLabel } from "./format";

export const metadata: Metadata = {
  title: "Your account",
  robots: { index: false, follow: false },
};

const linkClass =
  "rounded text-neutral-900 underline hover:text-neutral-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900";

export default async function AccountPage() {
  const { session, customer } = await requireCustomer("/account");
  const orders = await listCustomerOrders(getDb(), customer.id);

  return (
    <div className="mx-auto max-w-3xl">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-neutral-900">Your account</h1>
          <p className="mt-1 text-neutral-700">
            Signed in as <span className="font-medium">{session.email}</span>
          </p>
        </div>
        {/* POST (not a link) so prefetching can never sign anyone out. */}
        <form action="/auth/logout" method="post">
          <button
            type="submit"
            className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-900 hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
          >
            Sign out
          </button>
        </form>
      </div>

      <h2 className="mt-10 text-lg font-semibold text-neutral-900">Orders</h2>
      {orders.length === 0 ? (
        <p className="mt-2 text-neutral-700">
          No orders yet.{" "}
          <Link href="/collections/all" className={linkClass}>
            Start shopping
          </Link>
          . Orders placed as a guest with this email address appear here once you sign in
          with that address.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-neutral-200 border-y border-neutral-200">
          {orders.map((order) => (
            <li key={order.id}>
              <Link
                href={`/account/orders/${order.id}`}
                className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-4 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
              >
                <span className="font-medium text-neutral-900">{orderNumber(order)}</span>
                <span className="text-sm text-neutral-700">{formatOrderDate(order.createdAt)}</span>
                <span className="text-sm text-neutral-700">{orderStatusLabel(order.status)}</span>
                <span className="text-sm font-medium text-neutral-900">
                  {formatPrice(order.totalCents)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
