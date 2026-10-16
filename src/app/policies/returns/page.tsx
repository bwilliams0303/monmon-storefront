import type { Metadata } from "next";
import Link from "next/link";
import { BUSINESS_FACTS } from "@/lib/policies/business-facts";
import { PolicyList, PolicyPage, PolicySection } from "../policy-page";

// TODO (before launch): have this reviewed before launch; not legal advice.
// Every business fact comes from src/lib/policies/business-facts.ts (the cancel window is
// STORE_CONFIG.cancelWindowMinutes in src/lib/store-config.ts).

export const metadata: Metadata = {
  title: "Returns policy",
  description: `How to cancel an order, return items for store credit, or report a damaged or wrong item from ${BUSINESS_FACTS.storeName}.`,
  alternates: { canonical: "/policies/returns" },
};

export default function ReturnsPolicyPage() {
  const customerPays = BUSINESS_FACTS.returnShippingPaidBy === "customer";

  return (
    <PolicyPage title="Returns policy" lead="Not quite right? Exchange it for store credit.">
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
            If we sent you a damaged or wrong item, we pay for the return and you choose a replacement or a
            refund to your card.
          </li>
        </PolicyList>
      </PolicySection>

      <PolicySection title={`Cancel within ${BUSINESS_FACTS.cancelWindow} for a full refund`}>
        <p>
          You can cancel an order for a full refund to your original payment method within{" "}
          {BUSINESS_FACTS.cancelWindow} of placing it.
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
      </PolicySection>

      <PolicySection title="Returns for store credit">
        <p>
          After the {BUSINESS_FACTS.cancelWindow} cancel window, we accept returns for{" "}
          <strong className="font-semibold">store credit</strong>, not money back, when all of these are true:
        </p>
        <PolicyList>
          <li>The items are unworn and unwashed.</li>
          <li>The original tags are still attached.</li>
          <li>
            You start the return within {BUSINESS_FACTS.returnWindowDays} days of delivery.
          </li>
        </PolicyList>
        <p>
          <strong className="font-semibold">Not returnable:</strong> items that have been worn or washed, and
          items with the tags removed.
          {BUSINESS_FACTS.finalSaleItems ? <> {BUSINESS_FACTS.finalSaleItems}</> : null}
        </p>
      </PolicySection>

      <PolicySection title="How to start a return">
        <ol className="list-decimal space-y-2 pl-6 marker:text-stone">
          <li>
            Email us at {BUSINESS_FACTS.contactEmail} within {BUSINESS_FACTS.returnWindowDays} days of delivery.
            Include your order number and the items you want to return.
          </li>
          <li>We will tell you the address to send the items to and any next steps.</li>
          <li>Pack the items securely and ship them back.</li>
        </ol>
        <p>Please don&apos;t send items back before we confirm, so nothing gets lost.</p>
        {customerPays ? (
          <p>
            You pay the postage to send the items back. Please use a service with tracking and keep your
            receipt: we can&apos;t give credit for a package we never receive.
          </p>
        ) : (
          <p>We pay for return shipping. We will email you a prepaid return label.</p>
        )}
      </PolicySection>

      <PolicySection title="How store credit works">
        <PolicyList>
          <li>
            Your credit is what you paid for the returned items, including their share of any discount code and
            of the sales tax. Original shipping is not included.
          </li>
          <li>
            When we have checked your return, we email you a one-time code worth that amount. It never expires.
          </li>
          <li>
            Enter the code in the promotion code box at checkout. One code can be used per checkout. If your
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
          If your item arrived damaged or defective, or we sent the wrong item, we will make it right and we
          pay for the return.
        </p>
        <ol className="list-decimal space-y-2 pl-6 marker:text-stone">
          <li>
            Within {BUSINESS_FACTS.returnWindowDays} days of delivery, email {BUSINESS_FACTS.contactEmail} your
            order number and photos of the item with the tag still attached.
          </li>
          <li>We email you a prepaid return label.</li>
          <li>
            When we receive the item, you choose a replacement (if we have it in stock) or a refund to your
            original payment method. Card refunds usually take {BUSINESS_FACTS.refundProcessingDays} to appear.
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
          Email {BUSINESS_FACTS.contactEmail}. See also our{" "}
          <Link href="/policies/shipping" className="underline underline-offset-2">
            shipping policy
          </Link>
          .
        </p>
      </PolicySection>
    </PolicyPage>
  );
}
