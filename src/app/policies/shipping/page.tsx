import { BLACK_FRIDAY, freeShippingForAllActive } from "@/lib/black-friday";
import type { Metadata } from "next";
import Link from "next/link";
import { formatPrice } from "@/lib/catalog/format";
import { BUSINESS_FACTS } from "@/lib/policies/business-facts";
import { CHRISTMAS_SHIPPING } from "@/lib/holiday-shipping";
import { STORE_CONFIG } from "@/lib/store-config";
import { PolicyList, PolicyPage, PolicySection } from "../policy-page";

// TODO (before launch): have this reviewed before launch; not legal advice.
// Business facts come from src/lib/policies/business-facts.ts; the shipping
// prices and free-standard-shipping threshold come from src/lib/store-config.ts.

export const metadata: Metadata = {
  title: "Shipping policy",
  description: `Where ${BUSINESS_FACTS.storeName} ships, what standard and express shipping cost, and how long orders take.`,
  alternates: { canonical: "/policies/shipping" },
};

export default function ShippingPolicyPage() {
  const standardRate = formatPrice(STORE_CONFIG.shippingFlatRateCents);
  const expressRate = formatPrice(STORE_CONFIG.expressShippingRateCents);
  const threshold = formatPrice(STORE_CONFIG.freeShippingThresholdCents);

  return (
    <PolicyPage
      title="Shipping policy"
      lead="Every order is packed by us and shipped within the US, standard or express."
    >
      <PolicySection title="Where we ship">
        <p>
          We ship within the United States only. We can&apos;t ship to other countries yet. We
          ship to street addresses; please check your address carefully at checkout.
        </p>
      </PolicySection>

      <PolicySection title="Shipping options and cost">
        <p>You choose one of two services at checkout. Both ship with USPS.</p>
        <PolicyList>
          <li>
            <strong className="font-medium">Standard:</strong> USPS Ground Advantage, {standardRate}.
            Once shipped, it usually arrives in {BUSINESS_FACTS.standardTransitTime}.
          </li>
          <li>
            <strong className="font-medium">Express:</strong> USPS Priority Mail, {expressRate}. Once
            shipped, it usually arrives in {BUSINESS_FACTS.expressTransitTime}.
          </li>
        </PolicyList>
        <p>
          Standard shipping is free when your order&apos;s items total, after any discount or store-credit
          code and before tax and shipping, is {threshold} or more. If a discount brings your items total
          under {threshold}, standard shipping is {standardRate}. Express shipping is always {expressRate},
          even when standard shipping is free.
        </p>
        {freeShippingForAllActive() ? (
          <p>
            <strong className="font-medium">Black Friday:</strong> through {BLACK_FRIDAY.endsLabel}, standard
            shipping is free on every order, whatever its total. Express shipping is still {expressRate}.
          </p>
        ) : null}
        <p>
          Both prices are shown at checkout before you pay. Sales tax is calculated at checkout from your
          shipping address.
        </p>
      </PolicySection>

      <PolicySection title="How long it takes">
        <PolicyList>
          <li>
            Processing: orders enter our packing queue within 24 hours, and we ship them within{" "}
            {BUSINESS_FACTS.processingTime} of the time you buy. Your order is not
            shipped during its first {BUSINESS_FACTS.cancelWindow}, because that is when you can cancel it for
            a full refund: sign in and open the order in your account, or select View your order in your
            confirmation email, then select Cancel order (see our{" "}
            <Link href="/policies/returns" className="underline underline-offset-2">
              returns policy
            </Link>
            ).
          </li>
          <li>
            Delivery with standard shipping: once shipped, most orders arrive within{" "}
            {BUSINESS_FACTS.standardTransitTime}. Counting processing, that is usually{" "}
            {BUSINESS_FACTS.standardDeliveryTime} from the day you buy.
          </li>
          <li>
            Delivery with express shipping: once shipped, most orders arrive within{" "}
            {BUSINESS_FACTS.expressTransitTime}. Counting processing, that is usually{" "}
            {BUSINESS_FACTS.expressDeliveryTime} from the day you buy.
          </li>
        </PolicyList>
        <p>
          Express shipping is a faster delivery after we ship. It does not change our processing time.
          Delivery times are estimates, not guarantees, because the carrier sets them. Busy seasons,
          weather and carrier delays can add time.
        </p>
        <p>
          <strong className="font-medium">If we can&apos;t ship on time:</strong> we ship every order within{" "}
          {BUSINESS_FACTS.processingTime} of purchase. If we can&apos;t, we will email you with a new shipping date.
          You can then agree to wait, or cancel the
          order for a full refund through our <Link href="/contact?topic=shipping" className="underline underline-offset-2">contact form</Link>.
        </p>
      </PolicySection>

      <PolicySection title="Holiday shipping, 2026">
        <p>
          To get your order by Christmas, order by {CHRISTMAS_SHIPPING.standardCutoffLabel} with standard
          shipping or {CHRISTMAS_SHIPPING.expressCutoffLabel} with express shipping. These dates are our
          best estimate, not a guarantee, because carriers set delivery times and are busiest in December.
        </p>
      </PolicySection>

      <PolicySection title="Tracking">
        <p>
          When your order ships we email you a tracking number. If you have an account, you can
          also find it on your order page.
        </p>
      </PolicySection>

      <PolicySection title="Lost, delayed or damaged packages">
        <p>
          If your package hasn&apos;t arrived a week after the estimate, contact us through our{" "}
          <Link href="/contact?topic=shipping" className="underline underline-offset-2">contact form</Link> with your order number and we will make it right. If an item
          arrives damaged, or it is the wrong item, send us photos of it with the tag still attached
          through our <Link href="/contact?topic=damaged" className="underline underline-offset-2">contact form</Link> within {BUSINESS_FACTS.returnWindowDays} days of delivery; once we approve it we email you a prepaid return label at no cost to you,
          then send a replacement or a refund to your card. See our{" "}
          <Link href="/policies/returns" className="underline underline-offset-2">
            returns policy
          </Link>{" "}
          for cancellations, returns and store credit.
        </p>
      </PolicySection>
    </PolicyPage>
  );
}
