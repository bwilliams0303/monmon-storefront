import type { Metadata } from "next";
import Link from "next/link";
import { BUSINESS_FACTS } from "@/lib/policies/business-facts";
import { PolicyList, PolicyPage, PolicySection } from "../policy-page";

// TODO (before launch): have this reviewed before launch; not legal advice.
// Every business fact comes from src/lib/policies/business-facts.ts.
// The liability, warranty and dispute sections especially need a lawyer's eye.

export const metadata: Metadata = {
  title: "Terms of service",
  description: `The terms for using the ${BUSINESS_FACTS.storeName} website and buying from us.`,
  alternates: { canonical: "/policies/terms" },
};

export default function TermsPage() {
  return (
    <PolicyPage title="Terms of service">
      <PolicySection title="About these terms">
        <p>
          This website is run by {BUSINESS_FACTS.legalName} (&quot;{BUSINESS_FACTS.storeName}&quot;,
          &quot;we&quot;), {BUSINESS_FACTS.mailingAddress}. By using the site or placing an order
          you agree to these terms, our{" "}
          <Link href="/policies/privacy" className="underline underline-offset-2">
            privacy policy
          </Link>
          , our{" "}
          <Link href="/policies/shipping" className="underline underline-offset-2">
            shipping policy
          </Link>{" "}
          and our{" "}
          <Link href="/policies/returns" className="underline underline-offset-2">
            returns policy
          </Link>
          . If you don&apos;t agree, please don&apos;t use the site.
        </p>
      </PolicySection>

      <PolicySection title="Orders and prices">
        <PolicyList>
          <li>Prices are in US dollars. Sales tax and shipping are shown at checkout.</li>
          <li>
            Your order is a request to buy. It is accepted when we ship it, and we may cancel or
            limit an order, for example if an item is out of stock, a price is wrong, or we
            suspect fraud. If we cancel after you paid, we refund you in full.
          </li>
          <li>
            You can cancel your own order for a full refund within {BUSINESS_FACTS.cancelWindow} of placing it,
            from your account or from the link in your order confirmation email. After that, items can be returned for store credit as described in our returns
            policy; money is refunded to your card only when the mistake was ours (a damaged or wrong item).
          </li>
          <li>
            When you click Checkout we hold your items for a short time so they are available to
            pay for. If you don&apos;t pay in time, the hold ends.
          </li>
          <li>
            Payments are processed by Stripe. Discount codes are single use and can&apos;t be
            combined unless we say so. Store credit codes never expire, work for one checkout (any
            unused balance is issued as a new code), have no cash value, and are the holder&apos;s to
            look after: we can&apos;t replace a lost or shared code.
          </li>
          <li>
            Product photos and colors are as accurate as we can make them, but screens differ.
          </li>
        </PolicyList>
      </PolicySection>

      <PolicySection title="Your account">
        <p>
          You are responsible for keeping your sign-in details safe and for what happens under your
          account. Give us accurate information, and tell us at {BUSINESS_FACTS.contactEmail} if
          you think someone else is using your account.
        </p>
      </PolicySection>

      <PolicySection title="Reviews">
        <p>
          Only customers who bought a product can review it. By posting a review you let us display
          it on the site. Reviews must be honest and about the product, and must not include
          anything unlawful, abusive or private. We may edit for length or decline to publish any
          review.
        </p>
      </PolicySection>

      <PolicySection title="Acceptable use">
        <p>
          Please don&apos;t misuse the site: no attempts to break or overload it, to access other
          people&apos;s accounts or data, or to place orders with stolen payment details or
          automated tools.
        </p>
      </PolicySection>

      <PolicySection title="Our content">
        <p>
          The designs, photos, text and logos on this site belong to {BUSINESS_FACTS.legalName} or
          are used with permission. You may not copy or reuse them without our written permission.
        </p>
      </PolicySection>

      <PolicySection title="Warranty and liability">
        <p>
          We take care to sell good products, but the site and products are provided &quot;as
          is&quot; to the fullest extent the law allows, without any promises beyond those the law
          requires. To the fullest extent the law allows, our total liability for any claim
          relating to an order is limited to the amount you paid for that order, and we are not
          liable for indirect or consequential losses. Nothing here limits rights you have under
          the law that can&apos;t be limited.
        </p>
      </PolicySection>

      <PolicySection title="Governing law">
        <p>
          These terms are governed by the laws of the State of {BUSINESS_FACTS.governingState}.
          Disputes will be handled in the courts of {BUSINESS_FACTS.disputeVenue}, unless the law
          says otherwise. Please contact us first at {BUSINESS_FACTS.contactEmail}; most problems
          can be fixed quickly.
        </p>
      </PolicySection>

      <PolicySection title="Changes">
        <p>
          We may update these terms. The date at the top shows the latest version. Orders are
          covered by the terms in place when you placed them.
        </p>
      </PolicySection>
    </PolicyPage>
  );
}
