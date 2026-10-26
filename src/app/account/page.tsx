import type { Metadata } from "next";
import Link from "next/link";
import { requireCustomer } from "@/lib/auth/dal";
import { listCustomerOrders } from "@/lib/auth/orders";
import { formatPrice } from "@/lib/catalog/format";
import { getDb } from "@/lib/db";
import { orderNumber } from "@/lib/email/templates";
import { BUSINESS_FACTS } from "@/lib/policies/business-facts";
import { listCustomerStoreCredit } from "@/lib/returns/credit";
import { formatOrderDate, orderStatusLabel } from "./format";

export const metadata: Metadata = {
  title: "Your account",
  robots: { index: false, follow: false },
};

const linkClass = "text-olive underline underline-offset-2 hover:text-olive-deep";

export default async function AccountPage() {
  const { session, customer } = await requireCustomer("/account");
  const orders = await listCustomerOrders(getDb(), customer.id);
  const credit = await listCustomerStoreCredit(getDb(), customer.id);

  return (
    <div className="container-page pb-20 pt-12 sm:pb-28 sm:pt-16">
      <div className="mx-auto max-w-[840px]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="heading-serif text-[40px] sm:text-[52px]">Your account</h1>
            <p className="mt-3 text-body text-stone">
              Signed in as <span className="text-moss">{session.email}</span>
            </p>
          </div>
          {/* POST (not a link) so prefetching can never sign anyone out. */}
          <form action="/auth/logout" method="post">
            <button type="submit" className="btn-secondary">
              Sign out
            </button>
          </form>
        </div>

        <h2 className="heading-serif mt-14 text-h3">Store credit</h2>
        {credit.length === 0 ? (
          <p className="mt-4 text-body text-stone">
            No store credit right now. Store credit from a return appears here, and is also emailed to you.
          </p>
        ) : (
          <>
            <ul className="card mt-4 divide-y divide-line !py-2">
              {credit.map((item) => (
                <li
                  key={item.code}
                  className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-4"
                >
                  <span className="font-mono text-moss">{item.code}</span>
                  <span className="text-small text-stone">From order MM-{item.orderId}</span>
                  <span className="text-small text-moss">{formatPrice(item.amountCents)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-small text-stone">
              Type a code into the promotion code box at checkout. It never expires and works for one
              checkout; if your order costs less than the code, we email you a new code for the rest. Treat
              codes like cash.
            </p>
          </>
        )}

        <h2 className="heading-serif mt-14 text-h3">Orders</h2>
        {orders.length === 0 ? (
          <p className="mt-4 text-body text-stone">
            No orders yet.{" "}
            <Link href="/collections/all" className={linkClass}>
              Start shopping
            </Link>
            . Orders placed as a guest with this email address appear here once you sign in with that address.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-line border-y border-line">
            {orders.map((order) => (
              <li key={order.id}>
                <Link
                  href={`/account/orders/${order.id}`}
                  className="grid min-h-[44px] grid-cols-[1fr_auto] items-center gap-x-6 gap-y-2 px-2 py-4 hover:bg-linen sm:grid-cols-[110px_140px_1fr_auto]"
                >
                  <span className="text-moss">{orderNumber(order)}</span>
                  <span className="text-small text-stone">{formatOrderDate(order.createdAt)}</span>
                  <span className="tag col-span-2 justify-self-start sm:col-span-1">{orderStatusLabel(order)}</span>
                  <span className="text-small text-moss">{formatPrice(order.totalCents)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}

        <h2 className="heading-serif mt-14 text-h3">Your information</h2>
        <p className="mt-4 text-body text-stone">
          We keep your email, your name, your order history and any reviews you write. To change your
          name or fix an address, email us at{" "}
          <a href={`mailto:${BUSINESS_FACTS.contactEmail}`} className={linkClass}>
            {BUSINESS_FACTS.contactEmail}
          </a>{" "}
          and we&apos;ll update it. You can also ask us to delete your account and data; we&apos;ll reply
          to confirm. We may keep order records we&apos;re required to keep for tax and accounting. Read
          more in our{" "}
          <Link href="/policies/privacy" className={linkClass}>
            Privacy policy
          </Link>
          .
        </p>
        <p className="mt-4">
          <a
            href={`mailto:${BUSINESS_FACTS.contactEmail}?subject=${encodeURIComponent("Request to delete my account and data")}`}
            className="btn-secondary"
          >
            Request to delete your account and data
          </a>
        </p>
      </div>
    </div>
  );
}
