import type { Metadata } from "next";
import Link from "next/link";
import { BUSINESS_FACTS } from "@/lib/policies/business-facts";
import { PolicyList, PolicyPage, PolicySection } from "../policy-page";

// TODO (before launch): have this reviewed by a lawyer before launch; this is starter text, not
// legal advice. Every business fact comes from src/lib/policies/business-facts.ts (the cancel
// window is STORE_CONFIG.cancelWindowMinutes in src/lib/store-config.ts).
//
// This page IS the refund policy ("Returns & refunds" in the title, the heading and the footer).
// Checked against the code: card refunds only for our own mistakes (isOurMistake in
// src/lib/returns/reasons.ts); everything else is store credit; store credit codes are made with no
// end date, so they never expire; an oversold order is refunded in full automatically. The 30-day
// window and the "unworn, unwashed, tags on" rules are checked by a person when the return is
// recorded in the admin, not by code.

export const metadata: Metadata = {
  title: "Returns & refunds",
  description: `How to cancel an order, return items for store credit, get a refund for a damaged or wrong item, and how long it all takes at ${BUSINESS_FACTS.storeName}.`,
  alternates: { canonical: "/policies/returns" },
};

export default function ReturnsPolicyPage() {
  const customerPays = BUSINESS_FACTS.returnShippingPaidBy === "customer";
  // The steps below describe the prepaid-label process, so they only read right while the shop pays.

  return (
    <PolicyPage title="Returns & refunds" lead="Not quite right? Exchange it for store credit.">
      <PolicySection title="The short version">
        <PolicyList>
          <li>
            Changed your mind right after ordering? Cancel within {BUSINESS_FACTS.cancelWindow} for a full
            refund.
          </li>
          <li>
            After that, you can return unworn, unwashed items with their tags attached within{" "}
            {BUSINESS_FACTS.returnWindowDays} days of delivery, for store credit.
          </li>
          <li>
            We review and approve every return first, then email you a prepaid return label at no cost to you.
          </li>
          <li>
            If we sent you a damaged or wrong item, we refund your original payment method or send a replacement.
            Other returns are refunded as store credit.
          </li>
        </PolicyList>
      </PolicySection>

      <PolicySection title={`Cancel within ${BUSINESS_FACTS.cancelWindow} for a full refund`}>
        <p>
          You can cancel an order for a full refund to your original payment method within{" "}
          {BUSINESS_FACTS.cancelWindow} of placing it. The refund appears on your statement in about{" "}
          {BUSINESS_FACTS.refundProcessingDays}, depending on your bank. If you paid part of the order with a store credit code, that
          part comes back to you as a new store credit code.
        </p>
        <PolicyList>
          <li>
            If you have an account: sign in, open the order in your account and select Cancel order.
          </li>
          <li>
            If you checked out as a guest: select View your order in your order confirmation email, then select
            Cancel order. You don&apos;t need an account.
          </li>
        </PolicyList>
        <p>
          After {BUSINESS_FACTS.cancelWindow} the Cancel order button is gone and we start preparing your order,
          but you can still return it as described below.
        </p>
        <p>
          Rarely, the last of an item sells to someone else in the moment you pay. If that happens we refund
          your whole order automatically and email you to say sorry.
        </p>
      </PolicySection>

      <PolicySection title="Returns for store credit">
        <p>
          After the {BUSINESS_FACTS.cancelWindow} cancel window, we accept other returns (for example, the wrong
          size or you changed your mind) for{" "}
          <strong className="font-medium">store credit</strong>, not money back, when all of these are true:
        </p>
        <PolicyList>
          <li>The items are unworn and unwashed.</li>
          <li>The original tags are still attached.</li>
          <li>
            You start the return within {BUSINESS_FACTS.returnWindowDays} days of delivery.
          </li>
        </PolicyList>
        <p>
          <strong className="font-medium">Not returnable (final sale):</strong> items that have been worn or
          washed, and items with the tags removed.
          {BUSINESS_FACTS.finalSaleItems ? <> {BUSINESS_FACTS.finalSaleItems}</> : null}
        </p>
      </PolicySection>

      <PolicySection title="How to start a return">
        <ol className="list-decimal space-y-2 pl-6 marker:text-stone">
          <li>
            Start your return through our <Link href="/contact?topic=returns" className="underline underline-offset-2">contact form</Link> within {BUSINESS_FACTS.returnWindowDays} days of delivery.
            Include your order number and the items you want to return. We reply to messages as soon as we
            see them, usually within 1 to 2 business days.
          </li>
          <li>We review and approve every return first.</li>
          <li>
            Once we approve it, we email you a prepaid return label. It costs you nothing. Print it and stick
            it on the package.
          </li>
          <li>Pack the items securely and ship them back.</li>
        </ol>
        <p>
          Please don&apos;t send anything back before we approve it, so nothing gets lost. We can&apos;t give
          credit for a package we never approved or received.
        </p>
        {customerPays ? (
          <p>You pay the postage to send the items back. Please use a service with tracking.</p>
        ) : null}
      </PolicySection>

      <PolicySection title="How store credit works">
        <PolicyList>
          <li>
            Your credit is what you paid for the returned items, including their share of any discount code and
            of the sales tax. Original shipping is not included. A free dog bandana from our two-sets offer
            was free, so returning it adds nothing to your credit.
          </li>
          <li>
            When we have received and checked your return, we email you a one-time code worth that amount,
            within {BUSINESS_FACTS.returnProcessingTime}. It never expires.
          </li>
          <li>
            Enter it in the Discount code box in your cart, then check out. One code can be used per checkout. If your
            order costs less than the code is worth, we email you a new code for the rest.
          </li>
          <li>
            Treat the code like cash. Anyone who has it can spend it, and we can&apos;t replace a code that is
            lost, shared or stolen.
          </li>
          <li>
            If you have an account, your unused codes are also listed on your{" "}
            <Link href="/account" className="underline underline-offset-2">
              account page
            </Link>
            .
          </li>
        </PolicyList>
      </PolicySection>

      <PolicySection title="Damaged, defective or wrong items">
        <p>
          If your item arrived damaged or defective, or we sent the wrong item, we will make it right, and the
          return costs you nothing. These are refunded to your original payment method.
        </p>
        <ol className="list-decimal space-y-2 pl-6 marker:text-stone">
          <li>
            Within {BUSINESS_FACTS.returnWindowDays} days of delivery, send us your order number and photos of the item with the tag still attached
            through our <Link href="/contact?topic=damaged" className="underline underline-offset-2">contact form</Link>.
          </li>
          <li>We review it and, once we approve it, email you a prepaid return label at no cost to you.</li>
          <li>
            When we receive the item, you choose a replacement (if we have it in stock) or a refund to your
            original payment method. We send the refund or replacement within{" "}
            {BUSINESS_FACTS.returnProcessingTime} of receiving the item, and a card refund usually takes{" "}
            {BUSINESS_FACTS.refundProcessingDays} to appear, depending on your bank.
          </li>
        </ol>
        <p>Items that have been worn can&apos;t be returned, even if they are damaged.</p>
      </PolicySection>

      <PolicySection title="Exchanges">
        <p>
          Need a different size or color? Return the item for store credit as described above and use the credit
          on a new order.
        </p>
      </PolicySection>

      <PolicySection title="Questions">
        <p>
          Use our <Link href="/contact?topic=returns" className="underline underline-offset-2">contact form</Link>. See also
          our{" "}
          <Link href="/policies/shipping" className="underline underline-offset-2">
            shipping policy
          </Link>
          .
        </p>
      </PolicySection>
    </PolicyPage>
  );
}
