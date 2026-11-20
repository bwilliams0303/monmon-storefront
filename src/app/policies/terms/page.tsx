import type { Metadata } from "next";
import Link from "next/link";
import { BUSINESS_FACTS } from "@/lib/policies/business-facts";
import { formatPrice } from "@/lib/catalog/format";
import { STORE_CONFIG } from "@/lib/store-config";
import { PolicyList, PolicyPage, PolicySection } from "../policy-page";

// TODO (before launch): have this reviewed by a lawyer before launch; this is starter text, not
// legal advice. Every business fact comes from src/lib/policies/business-facts.ts.
// No address is ever published here (owner's rule). Utah County is named only in "About these terms"
// and "Governing law", where the law needs a location.
// The liability, warranty and dispute sections especially need a lawyer's eye.
//
// LEFT FOR THE LAWYER TO DECIDE: there is deliberately NO arbitration clause and NO class-action
// waiver in these terms. Whether to add either is a legal choice with trade-offs; do not add one
// without advice.
//
// Checked against the code:
// - Store credit never expires: codes are made without an end date (createOneTimeCode in
//   src/lib/discounts/one-time.ts is called with no expiresAt for returns, cancels and leftovers).
//   If an expiry is ever added, change this page, the Returns page and the account page.
// - Only a signed-in customer with a paid, not-canceled order containing the product can review it
//   (findQualifyingOrderId in src/lib/reviews/service.ts). New and edited reviews wait for approval.
// - Complimentary dog bandana: rules in src/lib/cart/free-bandana.ts (two full sets = units of any
//   Women, Men, Kids or Baby product priced above $0; one per order; the customer adds it from the
//   cart; it falls back to its regular price if the cart drops below two sets; the cart shows a notice).
//   Returns page: it adds nothing to store credit.
// - Discount codes skip sale items (items with a crossed-out original price) and only reduce the
//   full-price lines; store credit is the exception and reaches every item (src/lib/discounts/sale.ts).
// - A customer can cancel within STORE_CONFIG.cancelWindowMinutes; the oversold case is refunded
//   automatically and in full (src/lib/orders/create.ts, cancel.ts).

export const metadata: Metadata = {
  title: "Terms of service",
  description: `The terms for using the ${BUSINESS_FACTS.storeName} website and buying from us.`,
  alternates: { canonical: "/policies/terms" },
};

export default function TermsPage() {
  return (
    <PolicyPage
      title="Terms of service"
      lead="The ground rules for using this site and buying from us, in plain words."
    >
      <PolicySection title="About these terms">
        <p>
          This website is run by {BUSINESS_FACTS.legalName} (&quot;{BUSINESS_FACTS.storeName}&quot;,
          &quot;we&quot;), based in {BUSINESS_FACTS.basedIn}. By using the site or
          placing an order you agree to these terms, our{" "}
          <Link href="/policies/privacy">privacy policy</Link>, our{" "}
          <Link href="/policies/shipping">shipping policy</Link> and our{" "}
          <Link href="/policies/returns">returns &amp; refunds policy</Link>. If you don&apos;t agree,
          please don&apos;t use the site.
        </p>
      </PolicySection>

      <PolicySection title="Who can buy">
        <PolicyList>
          <li>
            You must be 18 or older to place an order. If you are younger, a parent or guardian must place
            the order with you or for you.
          </li>
          <li>
            We ship to addresses in the United States only. Orders for shipping anywhere else are not
            accepted.
          </li>
          <li>Give us accurate information, and only use payment methods that are yours to use.</li>
        </PolicyList>
      </PolicySection>

      <PolicySection title="Orders and prices">
        <PolicyList>
          <li>
            Prices are in US dollars. Sales tax is worked out at checkout from your shipping address, and
            the cost of each shipping option is shown before you pay.
          </li>
          <li>
            Standard shipping (USPS Ground Advantage) is {formatPrice(STORE_CONFIG.shippingFlatRateCents)}, and
            free when your order&apos;s items total, after any discount or store-credit code and before tax
            and shipping, is {formatPrice(STORE_CONFIG.freeShippingThresholdCents)} or more. If a discount
            brings your items total under {formatPrice(STORE_CONFIG.freeShippingThresholdCents)}, standard
            shipping is {formatPrice(STORE_CONFIG.shippingFlatRateCents)}. Express shipping (USPS Priority
            Mail) is always {formatPrice(STORE_CONFIG.expressShippingRateCents)}.
          </li>
          <li>
            We try hard to get prices, photos and descriptions right. If we make a mistake, for example a
            wrong price, we may cancel the order. If you already paid, you get a full refund.
          </li>
          <li>
            Your order is a request to buy. We accept it when we ship it. We may cancel or limit an
            order, for example if an item is out of stock or we suspect fraud. If we cancel after you
            paid, we refund you in full.
          </li>
          <li>
            You can cancel your own order for a full refund within {BUSINESS_FACTS.cancelWindow} of
            placing it, from your account or from the link in your order confirmation email. After that,
            items can be returned as described in our{" "}
            <Link href="/policies/returns">returns &amp; refunds policy</Link>.
          </li>
          <li>
            When you click Checkout we hold your items for a short time so they are there when you pay. If
            you don&apos;t pay in time, the hold ends.
          </li>
          <li>
            Payments are processed by Stripe. Discount codes have their own conditions, such as an end
            date, and only one code can be used per checkout.
          </li>
          <li>Product photos and colors are as accurate as we can make them, but screens differ.</li>
        </PolicyList>
      </PolicySection>

      <PolicySection title="Shipping and delivery">
        <p>
          We ship within {BUSINESS_FACTS.processingTime} of purchase, as explained in our{" "}
          <Link href="/policies/shipping">shipping policy</Link>. If we can&apos;t ship in that time,
          we will email you with a new date. You can then agree to wait, or cancel the order for a full
          refund. Standard shipping usually arrives in {BUSINESS_FACTS.standardTransitTime} after we ship it and
          express shipping in {BUSINESS_FACTS.expressTransitTime}. Delivery times are estimates, not
          guarantees, because carriers set them.
        </p>
      </PolicySection>

      <PolicySection title="Store credit">
        <p>
          When you return an item for store credit, we give you a one-time code. These rules go with it:
        </p>
        <PolicyList>
          <li>The code never expires.</li>
          <li>It works for one checkout. If your order costs less than the code, we email you a new code for the rest.</li>
          <li>It has no cash value and can&apos;t be exchanged for money, except where the law says otherwise.</li>
          <li>
            Treat it like cash. Anyone who has the code can spend it, and we can&apos;t replace a code
            that is lost, shared or stolen.
          </li>
          <li>
            If you paid for an order partly with a store credit code and that order is then canceled or
            fully refunded, the credit comes back to you as a new code.
          </li>
        </PolicyList>
      </PolicySection>

      <PolicySection title="Welcome offer">
        <PolicyList>
          <li>
            When you create an account, we send you a one-time code for {STORE_CONFIG.welcomeOfferPercentOff}% off
            one order.
          </li>
          <li>
            There is one code per email address, ever. That includes if you delete your account and sign up
            again with the same address.
          </li>
          <li>
            Addresses that differ only by a &quot;+&quot; tag (and, for Gmail, by dots) count as the same
            address. For example, name+shop@gmail.com and na.me@gmail.com are the same as name@gmail.com.
          </li>
          <li>
            The code works once, and only while you are signed in to the account it was sent to. It can&apos;t
            be exchanged for cash.
          </li>
          <li>We can end the welcome offer at any time.</li>
        </PolicyList>
      </PolicySection>

      <PolicySection title="Discount codes and sale items">
        <PolicyList>
          <li>
            Discount codes don&apos;t apply to items that are already on sale or discounted. These are the
            items that show a crossed-out original price.
          </li>
          <li>
            If your order has both sale items and full-price items, you can still use a code. It only takes
            money off the full-price items.
          </li>
          <li>If every item in your order is on sale, a discount code can&apos;t be used on that order.</li>
          <li>
            Store credit is different. It works like a payment, not a discount, so it can be used on any
            item, including sale items.
          </li>
        </PolicyList>
      </PolicySection>

      <PolicySection title="Complimentary dog bandana">
        <PolicyList>
          <li>
            An order with at least two full pajama sets qualifies for one complimentary dog bandana. Full
            sets are adult sets, kids&apos; sets and baby rompers. Dog bandanas don&apos;t count toward the
            two.
          </li>
          <li>You get one bandana per order, however many sets the order has.</li>
          <li>
            Choose your print from the available prints in your cart before checkout. The bandana has to be
            in your cart to be included. We don&apos;t add it for you. It is priced at $0 at checkout.
          </li>
          <li>
            The offer is subject to availability. If your cart no longer has two full sets, the bandana is
            no longer complimentary and is charged at its regular price unless you remove it. Your cart
            shows a notice when this happens.
          </li>
          <li>
            The bandana has no cash or store credit value. Returning it doesn&apos;t add anything to a
            refund or store credit.
          </li>
          <li>
            We can change or end this offer at any time. It doesn&apos;t apply to orders already placed.
          </li>
        </PolicyList>
      </PolicySection>

      <PolicySection title="Your account">
        <p>
          You are responsible for keeping your sign-in details safe and for what happens under your
          account. Tell us through our <Link href="/contact?topic=account">contact form</Link> if you think someone else is using your account.
        </p>
        <p>
          Creating an account also signs you up for our newsletter, marketing emails and updates. You can
          unsubscribe at any time without deleting your account.
        </p>
        <p>
          To delete your account, ask us through our <Link href="/contact?topic=account">contact form</Link>;
          there is no delete button on the site. When we delete an account, we keep a scrambled (one-way
          hashed) record of the email address, so the welcome offer can&apos;t be claimed again. We keep order
          records for {BUSINESS_FACTS.recordRetentionYears} years for tax and accounting. Deleting your account
          also removes you from our newsletter list. See our{" "}
          <Link href="/policies/privacy">privacy policy</Link> for more.
        </p>
      </PolicySection>

      <PolicySection title="Reviews" id="reviews">
        <PolicyList>
          <li>Only customers who bought a product, and who are signed in, can review it.</li>
          <li>
            We want honest reviews, good or bad. We check each review before it shows, and we publish it
            whether it is positive or negative.
          </li>
          <li>
            We only remove or decline a review if it is spam, is offensive or abusive, shares private
            information (such as a phone number or address), or isn&apos;t about the product. We don&apos;t
            remove a review because it is critical.
          </li>
          <li>
            We never pay for reviews, and we never reward anyone for a positive one. We don&apos;t ask
            only happy customers to review.
          </li>
          <li>
            When you post a review, you give us a free, non-exclusive permission to show it, with your
            first name and the date, on this site and in our own marketing. You can ask us to take it down
            at any time through our <Link href="/contact?topic=other">contact form</Link>.
          </li>
        </PolicyList>
      </PolicySection>

      <PolicySection title="Acceptable use">
        <p>
          Please don&apos;t misuse the site: no attempts to break or overload it, to access other
          people&apos;s accounts or data, or to place orders with stolen payment details or automated
          tools.
        </p>
      </PolicySection>

      <PolicySection title="Our content">
        <p>
          The designs, photos, text and logos on this site belong to {BUSINESS_FACTS.legalName} or are
          used with permission. You may not copy or reuse them without our written permission. You may
          share a link to a page or a product.
        </p>
      </PolicySection>

      <PolicySection title="Warranty and liability">
        <p>
          We take care to sell good products. To the fullest extent the law allows, the site is provided
          &quot;as is&quot;, and we make no promises beyond those the law requires. Also to the fullest
          extent the law allows, we are not liable for indirect or consequential losses, and our total
          liability for any claim about an order is limited to the amount you paid for that order. Nothing
          here limits rights you have under the law that can&apos;t be limited.
        </p>
      </PolicySection>

      <PolicySection title="Governing law">
        <p>
          These terms are governed by the laws of the State of {BUSINESS_FACTS.governingState}. Disputes
          will be handled in the courts of {BUSINESS_FACTS.disputeVenue}, unless the law says otherwise.
          Please contact us first through our <Link href="/contact?topic=other">contact form</Link>. Most problems can be fixed quickly.
        </p>
      </PolicySection>

      <PolicySection title="Changes">
        <p>
          We may update these terms. The date at the top shows the latest version. Orders are covered by
          the terms in place when you placed them.
        </p>
      </PolicySection>

      <PolicySection title="Contact">
        <p>
          Use our <Link href="/contact?topic=other">contact form</Link>.
        </p>
      </PolicySection>
    </PolicyPage>
  );
}
