import type { Metadata } from "next";
import Link from "next/link";
import { formatPrice } from "@/lib/catalog/format";
import { BUSINESS_FACTS } from "@/lib/policies/business-facts";
import { STORE_CONFIG } from "@/lib/store-config";
import { PolicyList, PolicyPage, PolicySection } from "../policy-page";

// TODO (before launch): have this reviewed before launch; not legal advice.
// Business facts come from src/lib/policies/business-facts.ts; the shipping
// price and free-shipping threshold come from src/lib/store-config.ts.

export const metadata: Metadata = {
  title: "Shipping policy",
  description: `Where ${BUSINESS_FACTS.storeName} ships, what shipping costs, and how long orders take.`,
  alternates: { canonical: "/policies/shipping" },
};

export default function ShippingPolicyPage() {
  const flatRate = formatPrice(STORE_CONFIG.shippingFlatRateCents);
  const threshold = formatPrice(STORE_CONFIG.freeShippingThresholdCents);

  return (
    <PolicyPage
      title="Shipping policy"
      lead="Every order is packed by us and shipped within the US."
    >
      <PolicySection title="Where we ship">
        <p>
          We ship within the United States only. We can&apos;t ship to other countries yet. We
          ship to street addresses; please check your address carefully at checkout.
        </p>
      </PolicySection>

      <PolicySection title="What shipping costs">
        <PolicyList>
          <li>Shipping is a flat {flatRate} per order.</li>
          <li>
            Shipping is free when your order&apos;s items total, after any discount or store-credit code
            and before tax and shipping, is {threshold} or more. If a discount brings your items total
            under {threshold}, standard shipping applies.
          </li>
        </PolicyList>
        <p>
          The shipping cost is shown at checkout before you pay. Sales tax is calculated at
          checkout from your shipping address.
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
            Delivery: once shipped, most orders arrive within {BUSINESS_FACTS.transitTime}.
          </li>
        </PolicyList>
        <p>
          Delivery times are estimates, because the carrier sets them. Busy seasons, weather and carrier
          delays can add time.
        </p>
        <p>
          <strong className="font-medium">If we can&apos;t ship on time:</strong> we ship every order within{" "}
          {BUSINESS_FACTS.processingTime} of purchase. If we can&apos;t, we will email you with a new shipping date.
          You can then agree to wait, or cancel the
          order for a full refund through our <Link href="/contact?topic=shipping" className="underline underline-offset-2">contact form</Link>.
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
