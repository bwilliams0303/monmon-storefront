import type { Metadata } from "next";
import Link from "next/link";
import { CartFinish } from "@/components/cart-finish";
import { formatPrice } from "@/lib/catalog/format";
import { parseSessionId } from "@/lib/checkout/pending";
import { getStripe } from "@/lib/stripe";

export const metadata: Metadata = {
  title: "Order received",
  robots: { index: false, follow: false },
};

async function loadSession(sessionId: string) {
  try {
    return await getStripe().checkout.sessions.retrieve(sessionId, {
      expand: ["line_items"],
    });
  } catch {
    return null;
  }
}

/**
 * Display only. Orders are created by the checkout.session.completed webhook,
 * never here, and stock is not touched. The query param is used only to look
 * the session up at Stripe.
 */
export default async function CheckoutSuccessPage(props: PageProps<"/checkout/success">) {
  const raw = (await props.searchParams).session_id;
  const sessionId = parseSessionId(typeof raw === "string" ? raw : undefined);
  const session = sessionId ? await loadSession(sessionId) : null;

  if (!sessionId || !session || session.status !== "complete") {
    return (
      <div className="mx-auto max-w-xl py-12 text-center">
        <h1 className="text-2xl font-semibold text-neutral-900">
          We couldn&apos;t find that order
        </h1>
        <p className="mt-2 text-neutral-700">
          If you just paid, check your email for a confirmation. Otherwise your cart is
          still waiting for you.
        </p>
        <Link href="/cart" className={buttonClass}>
          Back to cart
        </Link>
      </div>
    );
  }

  const email = session.customer_details?.email;
  const details = session.total_details;
  const lineItems = session.line_items?.data ?? [];

  return (
    <div className="mx-auto max-w-xl py-8">
      <CartFinish sessionId={sessionId} />
      <h1 className="text-2xl font-semibold text-neutral-900">Thank you for your order</h1>
      <p className="mt-2 text-neutral-700">
        {email
          ? `We'll send a confirmation to ${email} once your order is processed.`
          : "We'll send a confirmation email once your order is processed."}
      </p>

      <section aria-labelledby="summary-heading" className="mt-8">
        <h2 id="summary-heading" className="text-lg font-semibold text-neutral-900">
          Order summary
        </h2>
        <ul className="mt-3 divide-y divide-neutral-200 border-y border-neutral-200">
          {lineItems.map((item) => (
            <li key={item.id} className="flex justify-between gap-4 py-3 text-sm">
              <span className="text-neutral-900">
                {item.description} <span className="text-neutral-700">x {item.quantity}</span>
              </span>
              <span className="text-neutral-900">{formatPrice(item.amount_subtotal)}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-4 space-y-1 text-sm">
          <Row label="Subtotal" cents={session.amount_subtotal} />
          {details && details.amount_discount > 0 ? (
            <Row label="Discount" cents={-details.amount_discount} />
          ) : null}
          <Row label="Shipping" cents={details?.amount_shipping ?? 0} />
          <Row label="Tax" cents={details?.amount_tax ?? 0} />
          <Row label="Total" cents={session.amount_total} strong />
        </dl>
      </section>

      <Link href="/collections/all" className={buttonClass}>
        Keep shopping
      </Link>
    </div>
  );
}

const buttonClass =
  "mt-8 inline-block rounded-md bg-neutral-900 px-6 py-3 text-sm font-medium text-white hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900";

function Row({
  label,
  cents,
  strong = false,
}: {
  label: string;
  cents: number | null;
  strong?: boolean;
}) {
  return (
    <div
      className={`flex justify-between ${strong ? "pt-2 text-base font-semibold" : "text-neutral-700"}`}
    >
      <dt>{label}</dt>
      <dd>{cents === null ? "" : formatPrice(cents)}</dd>
    </div>
  );
}
