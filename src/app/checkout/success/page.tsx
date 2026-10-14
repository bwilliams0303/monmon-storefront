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
        <h1 className="heading-serif text-3xl">We couldn&apos;t find that order</h1>
        <p className="mt-4 text-ink-600">
          If you just paid, check your email for a confirmation. Otherwise your cart is
          still waiting for you.
        </p>
        <Link href="/cart" className="btn-secondary mt-6 inline-block">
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
      <h1 className="heading-serif text-3xl">Thank you for being part of Mon Mon</h1>
      <p className="mt-4 text-ink-600">
        {email
          ? `We'll send a confirmation to ${email} once your order is processed.`
          : "We'll send a confirmation email once your order is processed."}
      </p>

      <section aria-labelledby="summary-heading" className="card mt-8">
        <h2 id="summary-heading" className="label-caps">
          Order summary
        </h2>
        <ul className="mt-4 divide-y divide-line border-y border-line">
          {lineItems.map((item) => (
            <li key={item.id} className="flex justify-between gap-4 py-3 text-sm">
              <span className="text-ink-900">
                {item.description} <span className="text-ink-600">x {item.quantity}</span>
              </span>
              <span className="text-ink-900">{formatPrice(item.amount_subtotal)}</span>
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

      <Link href="/collections/all" className="btn-secondary mt-8 inline-block">
        Keep shopping
      </Link>
    </div>
  );
}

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
      className={`flex justify-between ${strong ? "border-t border-line pt-2 text-base font-semibold text-ink-900" : "text-ink-600"}`}
    >
      <dt>{label}</dt>
      <dd>{cents === null ? "" : formatPrice(cents)}</dd>
    </div>
  );
}
