import type { Metadata } from "next";
import Link from "next/link";
import { BUSINESS_FACTS } from "@/lib/policies/business-facts";
import { PolicyList, PolicyPage, PolicySection } from "../policy-page";

// TODO (before launch): have this reviewed before launch; not legal advice.
// Every business fact comes from src/lib/policies/business-facts.ts.

export const metadata: Metadata = {
  title: "Returns policy",
  description: `How to return or exchange an order from ${BUSINESS_FACTS.storeName}.`,
  alternates: { canonical: "/policies/returns" },
};

export default function ReturnsPolicyPage() {
  const customerPays = BUSINESS_FACTS.returnShippingPaidBy === "customer";

  return (
    <PolicyPage title="Returns policy">
      <PolicySection title="Our promise">
        <p>
          We want you to love what you ordered. If something isn&apos;t right, you can return it
          within {BUSINESS_FACTS.returnWindowDays} days of delivery.
        </p>
      </PolicySection>

      <PolicySection title="What can be returned">
        <PolicyList>
          <li>Items that are unworn, unwashed and in their original condition.</li>
          <li>Items with the original tags still attached, where they came with tags.</li>
        </PolicyList>
        {BUSINESS_FACTS.finalSaleItems ? (
          <p>
            <strong className="font-semibold">Not returnable:</strong>{" "}
            {BUSINESS_FACTS.finalSaleItems}
          </p>
        ) : null}
      </PolicySection>

      <PolicySection title="How to start a return">
        <ol className="list-decimal space-y-1.5 pl-6">
          <li>
            Email us at {BUSINESS_FACTS.contactEmail} within {BUSINESS_FACTS.returnWindowDays}{" "}
            days of delivery. Include your order number and the items you want to return.
          </li>
          <li>We will reply with the address to send the items to and any next steps.</li>
          <li>Pack the items securely and ship them back.</li>
        </ol>
        <p>Please don&apos;t send items back before we reply, so nothing gets lost.</p>
      </PolicySection>

      <PolicySection title="Return shipping">
        {customerPays ? (
          <p>
            You pay to ship a return back to us, and we suggest using a tracked service because we
            can&apos;t refund a package we never receive. If your item arrived damaged or
            defective, or we sent the wrong item, we pay for the return. Email us and we will
            arrange it.
          </p>
        ) : (
          <p>
            We pay for return shipping. We will email you a prepaid return label after you contact
            us.
          </p>
        )}
        <p>
          Original shipping charges are not refunded unless the return is because of our mistake.
        </p>
      </PolicySection>

      <PolicySection title="Refunds">
        <p>
          When your return arrives and we have checked it, we refund the item price and the sales
          tax on it to your original payment method. This usually takes{" "}
          {BUSINESS_FACTS.refundProcessingDays} after we receive the package, and your bank may take
          a few more days to show it. We will email you when the refund is sent.
        </p>
      </PolicySection>

      <PolicySection title="Exchanges">
        <p>
          Need a different size or color? Email us and we will swap it if we have it in stock.
          Otherwise, return the item for a refund and place a new order.
        </p>
      </PolicySection>

      <PolicySection title="Damaged, defective or wrong items">
        <p>
          Email us at {BUSINESS_FACTS.contactEmail} with your order number and a photo. We will
          send a replacement or refund you, and cover the return shipping.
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
