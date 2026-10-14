import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CancelOrder } from "@/components/cancel-order";
import { OrderDetail } from "@/components/order-detail";
import { getSession } from "@/lib/auth/dal";
import { formatPrice } from "@/lib/catalog/format";
import { getDb } from "@/lib/db";
import { getCancelState } from "@/lib/orders/cancel";
import { formatMoment } from "@/lib/orders/cancel-window";
import { getThankYouView } from "@/lib/orders/thank-you";
import { getOrderByViewToken } from "@/lib/orders/view";

// The token in the URL is the only thing protecting this page, so keep it out of search
// engines and out of the Referer header of any link followed from here.
export const metadata: Metadata = {
  title: "Your order",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const linkClass = "text-sage-700 underline underline-offset-2 hover:text-ink-900";

export default async function OrderLinkPage(props: PageProps<"/orders/[token]">) {
  const { token } = await props.params;
  const db = getDb();

  // A malformed token and an unknown token get the same 404.
  const view = await getOrderByViewToken(db, token);
  if (!view) notFound();
  const { order, items } = view;

  // An order that belongs to an account is shown in that account (where its owner can cancel it):
  // signed in goes straight to the account, signed out signs in first and then lands there.
  if (order.customerId !== null) {
    const session = await getSession();
    redirect(session ? "/account" : `/auth/login?returnTo=${encodeURIComponent("/account")}`);
  }

  const [cancel, thankYou] = await Promise.all([
    getCancelState(db, order),
    getThankYouView(db, order.id),
  ]);
  return (
    <OrderDetail order={order} items={items} thankYou={thankYou}>
      {/* A guest's emailed link is their only way in, so the link itself lets them cancel. */}
      {cancel.canCancel ? (
        <CancelOrder
          target={{ kind: "guest", token: order.viewToken }}
          remainingMs={cancel.remainingMs}
          untilText={formatMoment(cancel.deadline, new Date())}
          totalText={formatPrice(order.totalCents)}
        />
      ) : cancel.note ? (
        <p className="mt-6 border border-line bg-cream-200 p-4 text-sm text-ink-900">{cancel.note}</p>
      ) : null}
      <p className="mt-6 border border-line bg-cream-200 p-4 text-sm text-ink-900">
        You don&apos;t need an account for this order.{" "}
        <Link href={`/auth/login?returnTo=${encodeURIComponent("/account")}`} className={linkClass}>
          Sign in or create an account
        </Link>{" "}
        with {order.email} to keep your future orders together.
      </p>
    </OrderDetail>
  );
}
