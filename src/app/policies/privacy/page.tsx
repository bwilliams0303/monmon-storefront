import type { Metadata } from "next";
import { BUSINESS_FACTS } from "@/lib/policies/business-facts";
import { PolicyList, PolicyPage, PolicySection } from "../policy-page";

// TODO (before launch): have this reviewed before launch; not legal advice.
// Every business fact comes from src/lib/policies/business-facts.ts.
// The vendor list below must match what the site actually uses (Stripe incl.
// Stripe Tax, Shippo, AWS hosting/Cognito/SES, Klaviyo, Google sign-in). Update it when
// a vendor is added or removed. Confirm the data-retention and privacy-rights
// wording against the law that applies to the business.

export const metadata: Metadata = {
  title: "Privacy policy",
  description: `What information ${BUSINESS_FACTS.storeName} collects, why, and who we share it with.`,
  alternates: { canonical: "/policies/privacy" },
};

export default function PrivacyPolicyPage() {
  return (
    <PolicyPage title="Privacy policy">
      <PolicySection title="Who we are">
        <p>
          This site is run by {BUSINESS_FACTS.legalName} (&quot;{BUSINESS_FACTS.storeName}&quot;,
          &quot;we&quot;), a small clothing business based in Utah. Questions about this policy:{" "}
          {BUSINESS_FACTS.contactEmail}.
        </p>
      </PolicySection>

      <PolicySection title="What we collect">
        <PolicyList>
          <li>
            <strong className="font-semibold">Orders:</strong> your name, email, shipping and
            billing address, phone number if you give one, and what you bought.
          </li>
          <li>
            <strong className="font-semibold">Payment:</strong> you pay on Stripe&apos;s secure
            page. We never see or store your full card number; Stripe gives us the order result,
            the card brand and the last four digits.
          </li>
          <li>
            <strong className="font-semibold">Account:</strong> if you create an account, your
            email and name, and your order history. Passwords are handled by our sign-in provider
            and are never visible to us. If you choose Google sign-in, Google tells us your name
            and email.
          </li>
          <li>
            <strong className="font-semibold">Reviews:</strong> if you write a review, the rating,
            text and your first name, which are shown publicly once approved.
          </li>
          <li>
            <strong className="font-semibold">Our email list:</strong> if you join it, your email
            address and where you joined from (our website launch page).
          </li>
          <li>
            <strong className="font-semibold">Messages:</strong> anything you email us.
          </li>
          <li>
            <strong className="font-semibold">Server logs:</strong> when you visit, our hosting
            records technical details such as your IP address, browser type and the pages
            requested, for security and troubleshooting.
          </li>
        </PolicyList>
      </PolicySection>

      <PolicySection title="How we use it">
        <PolicyList>
          <li>To take payment, calculate sales tax, ship and deliver your order.</li>
          <li>To email you order confirmations, shipping updates and sign-in codes.</li>
          <li>To handle returns, refunds and customer service.</li>
          <li>To keep the site secure and prevent fraud and abuse.</li>
          <li>To keep records the law requires, such as tax records.</li>
          <li>To email our launch news and offers to people who joined our email list.</li>
        </PolicyList>
        <p>
          We don&apos;t send marketing emails unless you ask us to, by joining our email list. Every
          marketing email has an unsubscribe link at the bottom. Use it at any time and we will stop
          sending them.
        </p>
      </PolicySection>

      <PolicySection title="Who we share it with">
        <p>
          We share information only with the services that help us run the shop, and only what each
          one needs:
        </p>
        <PolicyList>
          <li>
            <strong className="font-semibold">Stripe</strong>: payments and Stripe Tax (sales tax
            calculation).
          </li>
          <li>
            <strong className="font-semibold">Shippo and the carriers</strong> (such as USPS):
            your name, address and phone number, to buy and print shipping labels and deliver your
            package.
          </li>
          <li>
            <strong className="font-semibold">Amazon Web Services (AWS)</strong>: hosts this
            website and our data, provides sign-in (Amazon Cognito), and sends our emails (Amazon
            SES).
          </li>
          <li>
            <strong className="font-semibold">Klaviyo</strong>: stores our email list (the
            addresses of people who joined it) and sends our marketing emails. It also handles the
            unsubscribe link in those emails.
          </li>
          <li>
            <strong className="font-semibold">Google</strong>: only if you choose to sign in with
            Google.
          </li>
        </PolicyList>
        <p>
          We do not sell your personal information, and we do not share it for advertising. We may
          disclose information if the law requires it or to protect our rights.
        </p>
      </PolicySection>

      <PolicySection title="Cookies">
        <p>
          We use only the cookies the site needs to work. We do not use analytics, advertising or
          tracking cookies.
        </p>
        <PolicyList>
          <li>A cart cookie that remembers what is in your cart (kept up to 30 days).</li>
          <li>Sign-in cookies that keep you signed in, and a short-lived one used during sign-in.</li>
        </PolicyList>
        <p>
          Stripe and Google may set their own cookies on their own pages when you pay or sign in
          there.
        </p>
      </PolicySection>

      <PolicySection title="How long we keep it">
        <p>
          We keep order records for as long as needed for taxes, accounting and customer service,
          which is typically {"[7]"} years. Other information is kept only as long as it is useful
          for the purposes above.
        </p>
      </PolicySection>

      <PolicySection title="Your choices">
        <p>
          You can ask to see, correct or delete the personal information we hold about you by
          emailing {BUSINESS_FACTS.contactEmail}. We will say yes unless we need to keep something
          for legal or tax reasons. You can also ask us to delete your account.
        </p>
      </PolicySection>

      <PolicySection title="Security">
        <p>
          We use well-known services and encrypted connections to protect your information. No
          system is perfectly secure, so we can&apos;t promise absolute security.
        </p>
      </PolicySection>

      <PolicySection title="Children">
        <p>
          This site is not meant for children under 13, and we do not knowingly collect their
          information.
        </p>
      </PolicySection>

      <PolicySection title="Changes">
        <p>
          If we change this policy we will update the date at the top of this page.
        </p>
      </PolicySection>
    </PolicyPage>
  );
}
