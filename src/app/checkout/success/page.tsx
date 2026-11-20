import type { Metadata } from "next";
import Link from "next/link";
import { CartFinish } from "@/components/cart-finish";
import { PageTitleBand } from "@/components/page-title-band";
import { formatPrice } from "@/lib/catalog/format";
import { mayLookUpCheckoutSession } from "@/lib/checkout/known-session";
import { emailForDisplay } from "@/lib/checkout/mask-email";
import { parseSessionId, readPendingSessionId } from "@/lib/checkout/pending";
import { reportError } from "@/lib/monitoring";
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
  } catch (error) {
    reportError(error, { label: `Checkout success page: could not read Stripe session ${sessionId}` });
    return null;
  }
}

/**
 * Display only. Orders are created by the checkout.session.completed webhook,
 * never here, and stock is not touched. The query param is used only to look
 * the session up at Stripe, and only if our database issued that id (and the
 * caller is under the lookup rate limit); otherwise Stripe is never contacted.
 */
export default async function CheckoutSuccessPage(props: PageProps<"/checkout/success">) {
  const raw = (await props.searchParams).session_id;
  const sessionId = parseSessionId(typeof raw === "string" ? raw : undefined);
  const session =
    sessionId && (await mayLookUpCheckoutSession(sessionId)) ? await loadSession(sessionId) : null;

  if (!sessionId || !session || session.status !== "complete") {
    return (
      <>
        <PageTitleBand title="We couldn't find that order" />
        <div className="container-page py-12 sm:py-16">
          <div className="max-w-xl">
            <p className="text-lead text-stone">
              If you just paid, check your email for a confirmation. Otherwise your cart is
              still waiting for you. Need help?{" "}
              <Link href="/contact" className="link-inline">
                Contact us
              </Link>
              .
            </p>
            <Link href="/cart" className="btn-primary mt-8">
              Back to cart
            </Link>
          </div>
        </div>
      </>
    );
  }

  const email = emailForDisplay(
    session.customer_details?.email,
    sessionId,
    await readPendingSessionId(),
  );
  const details = session.total_details;
  const lineItems = session.line_items?.data ?? [];

  return (
    <>
      <PageTitleBand
        title="Thank you for being part of Mon Mon"
        intro={
          email
            ? `We'll send a confirmation to ${email} once your order is processed.`
            : "We'll send a confirmation email once your order is processed."
        }
      />
      <div className="container-page py-12 sm:py-16">
        <div className="max-w-2xl">
          <CartFinish sessionId={sessionId} />

          <section aria-labelledby="summary-heading" className="card mt-10">
            <h2 id="summary-heading" className="font-display text-h4 font-medium text-olive">
              Order summary
            </h2>
            <ul className="mt-5 divide-y divide-line border-y border-line">
              {lineItems.map((item) => (
                <li key={item.id} className="flex justify-between gap-4 py-4 text-small">
                  <span className="text-moss">
                    {item.description} <span className="text-stone">x {item.quantity}</span>
                  </span>
                  <span className="text-moss">{formatPrice(item.amount_subtotal)}</span>
                </li>
              ))}
            </ul>
            <dl className="mt-5 space-y-2 text-small">
              <Row label="Subtotal" cents={session.amount_subtotal} />
              {details && details.amount_discount > 0 ? (
                <Row label="Discount" cents={-details.amount_discount} />
              ) : null}
              <Row label="Shipping" cents={details?.amount_shipping ?? 0} />
              <Row label="Tax" cents={details?.amount_tax ?? 0} />
              <Row label="Total" cents={session.amount_total} strong />
            </dl>
          </section>

          <p className="mt-8 text-small text-stone">
            Need help with your order?{" "}
            <Link href="/contact" className="link-inline">
              Contact us
            </Link>
            .
          </p>

          <Link href="/collections/all" className="btn-primary mt-6">
            Keep shopping
          </Link>
        </div>
      </div>
    </>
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
      className={`flex justify-between ${strong ? "border-t border-line pt-3 text-body font-medium text-moss" : "text-stone"}`}
    >
      <dt>{label}</dt>
      <dd>{cents === null ? "" : formatPrice(cents)}</dd>
    </div>
  );
}
