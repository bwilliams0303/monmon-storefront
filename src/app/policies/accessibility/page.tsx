import type { Metadata } from "next";
import Link from "next/link";
import { BUSINESS_FACTS } from "@/lib/policies/business-facts";
import { PolicyList, PolicyPage, PolicySection } from "../policy-page";

// TODO (before launch): have this reviewed by a lawyer before launch; this is starter text, not
// legal advice.
// This statement states a GOAL (WCAG 2.1 level AA), not a conformance claim. Do not change it to
// say the site "conforms" or "is fully accessible" unless an audit proves it. Keep the "how we
// check" sentence true: today that is automated page checks (e2e/a11y-smoke.spec.ts and similar)
// plus keyboard testing by hand. The offer to place an order another way is a promise the owner
// must be able to keep.

export const metadata: Metadata = {
  title: "Accessibility statement",
  description: `How ${BUSINESS_FACTS.storeName} works to make this website usable for everyone, and how to get help.`,
  alternates: { canonical: "/policies/accessibility" },
};

export default function AccessibilityPage() {
  return (
    <PolicyPage
      title="Accessibility statement"
      lead="We want everyone to be able to shop here. If something gets in your way, tell us and we will help."
    >
      <PolicySection title="Our goal">
        <p>
          We are working to make this site meet the Web Content Accessibility Guidelines (WCAG) 2.1, level
          AA. That means things like text you can read against its background, a layout that works on a
          phone, a site you can use with a keyboard alone, and pages that work with screen readers.
        </p>
      </PolicySection>

      <PolicySection title="How we check">
        <PolicyList>
          <li>We run automated checks on our pages.</li>
          <li>We try the shop with a keyboard, without a mouse, including the cart and sign-in.</li>
          <li>We fix what we find.</li>
        </PolicyList>
        <p>
          We are a small team, and we are still learning. Some parts of the site may not meet the guidelines
          yet. We don&apos;t claim that every page is fully accessible.
        </p>
      </PolicySection>

      <PolicySection title="Things outside our control">
        <p>
          Payment happens on Stripe&apos;s secure checkout page, and signing in happens on our sign-in
          provider&apos;s page (or Google&apos;s, if you choose it). Those pages are run by other
          companies, so we can&apos;t change how they work.
        </p>
      </PolicySection>

      <PolicySection title="Need help, or found a problem?">
        <p>
          Use our <Link href="/contact?topic=other">contact form</Link>. Tell us the page, what you were trying to do, and
          what got in the way. If it helps, tell us what device or assistive technology you use. We will
          reply and work on a fix.
        </p>
        <p>
          If you can&apos;t use the site to order, tell us through the contact form what you would like and we will work out
          another way to place your order with you.
        </p>
      </PolicySection>
    </PolicyPage>
  );
}
