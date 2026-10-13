import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { OrderDetail } from "@/components/order-detail";
import { getSession } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";
import { getOrderByViewToken, sessionOwnsOrder } from "@/lib/orders/view";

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

  const session = await getSession();
  if (session && (await sessionOwnsOrder(db, session, order))) {
    redirect(`/account/orders/${order.id}`);
  }

  return (
    <OrderDetail order={order} items={items}>
      {session ? null : order.customerId !== null ? (
        <p className="mt-6 border border-line bg-cream-200 p-4 text-sm text-ink-900">
          <Link href={`/auth/login?returnTo=${encodeURIComponent("/account")}`} className={linkClass}>
            Sign in to see all your orders
          </Link>
        </p>
      ) : (
        <p className="mt-6 border border-line bg-cream-200 p-4 text-sm text-ink-900">
          This order was placed without an account. If you{" "}
          <Link href={`/auth/login?returnTo=${encodeURIComponent("/account")}`} className={linkClass}>
            sign in or create an account
          </Link>{" "}
          with the email address you used for this order, your orders will be listed together.
        </p>
      )}
    </OrderDetail>
  );
}
