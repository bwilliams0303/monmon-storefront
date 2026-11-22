import type { Metadata } from "next";
import Link from "next/link";
import { BUSINESS_FACTS } from "@/lib/policies/business-facts";
import { STORE_CONFIG } from "@/lib/store-config";
import { PolicyList, PolicyPage, PolicySection } from "../policy-page";

// TODO (before launch): have this reviewed by a lawyer before launch; this is starter text, not
// legal advice. Every business fact comes from src/lib/policies/business-facts.ts.
//
// Every statement below was checked against the code (see the notes in each section). Keep it that
// way: when the code changes, change the text.
// - The vendor list must match what the site actually uses (Stripe incl. Stripe Tax, Shippo, AWS
//   hosting/Cognito/SES/S3, Neon, Sentry error reports, Google sign-in, Cloudflare Turnstile on the
//   contact form when its keys are set: src/components/contact/turnstile.tsx). Update it when a vendor is
//   added or removed. Sentry is described as the code behaves (src/lib/monitoring: no IP, no user,
//   no session recording, redacted by scrub.ts); "no analytics" below stays true because it only
//   receives errors. It is off until a DSN is set, but the policy covers the live setup.
// - Written to cover California's CalOPPA and Delaware's DOPPA notice items (categories collected,
//   third-party sharing, how to review and correct, Do Not Track, how changes are announced,
//   effective date) and COPPA (children under 13). It does NOT claim a "Notice at Collection" or
//   a CCPA/state-law rights process, because a business this size is likely under those laws'
//   thresholds. Ask the lawyer whether that stays true as the business grows.
// - Deletion is handled by hand through the contact form (there is no delete-my-account button).
// - The email list lives in Klaviyo (src/lib/newsletter, docs/KLAVIYO.md). Klaviyo adds the
//   unsubscribe link to every campaign, so the wording below promises one. This page never mentions
//   a business address (owner's rule, 2026-11-07: marketing emails carry whatever the law requires).

export const metadata: Metadata = {
  title: "Privacy policy",
  description: `What information ${BUSINESS_FACTS.storeName} collects, why, who we share it with, and how to ask us to see, fix or delete it.`,
  alternates: { canonical: "/policies/privacy" },
};

export default function PrivacyPolicyPage() {
  const strong = "font-medium";

  return (
    <PolicyPage
      title="Privacy policy"
      lead="What we collect, why, who helps us with it, and how to ask us to change or delete it."
    >
      <PolicySection title="Who we are">
        <p>
          This site is run by {BUSINESS_FACTS.legalName} (&quot;{BUSINESS_FACTS.storeName}&quot;,
          &quot;we&quot;), a small family clothing business based in {BUSINESS_FACTS.basedIn}. This policy explains what we do with
          your personal information when you visit the site, shop, or sign in. Questions? Use our{" "}
          <Link href="/contact?topic=account">contact form</Link>.
        </p>
      </PolicySection>

      <PolicySection title="What we collect, and how">
        <p>We collect only what we need to run the shop.</p>
        <PolicyList>
          <li>
            <strong className={strong}>When you check out:</strong> your name, email, shipping address
            and what you bought. Stripe collects them on its payment page and passes them to us. Stripe
            may also pass us a billing postal code, or a phone number if your payment method or wallet
            supplies one. We never see or store your card number. Stripe gives us the order result, the
            amounts, and the card brand and last four digits.
          </li>
          <li>
            <strong className={strong}>Order history:</strong> every order we take is saved with its
            items, prices, tax, shipping, tracking number and status. If you ask for a return, we also
            save the return, its reason, and any store credit code we give you.
          </li>
          <li>
            <strong className={strong}>If you create an account or sign in:</strong> your email and name.
            Your password is handled by Amazon Cognito, our sign-in service, and is never visible to us.
            If you sign in with Google, Google tells us your name and email. For a forgotten password we
            keep your email and a scrambled copy of each reset code, which only works for 15 minutes.
          </li>
          <li>
            <strong className={strong}>Reviews:</strong> if you review something you bought, we save your
            rating and what you write, linked to your account and the order. Once we approve it, the site
            shows it with your first name and the date.
          </li>
          <li>
            <strong className={strong}>Our email list:</strong> if you join it or create an account, we send your email address
            to Klaviyo, which stores our list, along with where you joined from (the website or that you made an account).
          </li>
          <li>
            <strong className={strong}>Messages:</strong> anything you send us through our contact form or by email.
          </li>
          <li>
            <strong className={strong}>Technical information:</strong> when you use the site, your IP
            address reaches our servers, as it does for every website. We use it to slow down repeated
            attempts (for example guessing sign-in codes) and for security. For that, we store only a
            scrambled version of it, not the address itself, and only for a short time. Our hosting
            provider, AWS, also handles technical details such as your browser type and the pages
            requested, to deliver the site and keep it running.
          </li>
        </PolicyList>
      </PolicySection>

      <PolicySection title="Why we use it">
        <PolicyList>
          <li>To take payment, work out sales tax, and pack and ship your order.</li>
          <li>To email you order confirmations, shipping updates, return and refund notices, and sign-in or reset codes.</li>
          <li>To handle returns, refunds, store credit and customer service.</li>
          <li>To show reviews from people who bought the product.</li>
          <li>To keep the site secure and to prevent fraud and abuse.</li>
          <li>
            To make sure the one-time welcome code for new accounts is used once per person (see below).
          </li>
          <li>To keep the records the law requires, such as tax records.</li>
          <li>To send our newsletter and marketing emails, if you joined our list or created an account.</li>
        </PolicyList>
      </PolicySection>

      <PolicySection title="Who we share it with">
        <p>
          We share information only with the services that help us run the shop, and only what each one
          needs to do its job. Each has its own privacy policy.
        </p>
        <PolicyList>
          <li>
            <strong className={strong}>Stripe:</strong> takes your payment, works out sales tax from your
            shipping address, and handles refunds. Stripe also uses its own tools to spot fraud.
          </li>
          <li>
            <strong className={strong}>Shippo and the carriers (such as USPS):</strong> your name, address,
            email and phone number if we have one, so we can buy a shipping label and deliver your package.
          </li>
          <li>
            <strong className={strong}>Amazon Web Services (AWS):</strong> hosts this website and stores
            our images, runs sign-in (Amazon Cognito) and sends our emails to you (Amazon SES).
          </li>
          <li>
            <strong className={strong}>Klaviyo:</strong> stores our email list (the addresses of people who joined it or
            created an account) and sends our marketing emails. The unsubscribe link in those emails is handled by Klaviyo.
          </li>
          <li>
            <strong className={strong}>Neon:</strong> the database company that stores our orders,
            accounts and reviews.
          </li>
          <li>
            <strong className={strong}>Sentry:</strong> receives a technical error report when something on the
            site breaks, so we can fix it. The report holds the error, the page address (without anything after
            a question mark) and your browser type. We strip email addresses and sign-in details from it before
            it is sent, and we do not send your IP address or record what you do on the site.
          </li>
          <li>
            <strong className={strong}>Cloudflare:</strong> only if you use our contact form. Its Turnstile
            check makes sure a person, not a spam bot, is sending the message. To do that it looks at your
            browser, your device and your IP address.
          </li>
          <li>
            <strong className={strong}>Google:</strong> only if you choose Sign in with Google.
          </li>
        </PolicyList>
        <p>
          We may also share information if the law requires it, or to protect our rights, our customers
          or others. If the business is ever sold, your information would go to the new owner, who must
          honor this policy.
        </p>
      </PolicySection>

      <PolicySection title="What we don't do">
        <PolicyList>
          <li>We do not sell your personal information.</li>
          <li>We do not share it with anyone for advertising.</li>
          <li>We do not use analytics tools, advertising trackers or social media pixels on this site.</li>
          <li>We do not follow you around the web.</li>
        </PolicyList>
      </PolicySection>

      <PolicySection title="Cookies">
        <p>
          We use only the cookies the site needs to work, such as your cart and staying signed in. See
          our{" "}
          <Link href="/policies/cookies">cookie policy</Link> for the full list.
        </p>
      </PolicySection>

      <PolicySection title="Do Not Track">
        <p>
          Some browsers can send a &quot;Do Not Track&quot; signal. We don&apos;t track you across other
          websites or over time to show you ads, so there is nothing for that signal to switch off. The
          site treats every visitor the same way.
        </p>
      </PolicySection>

      <PolicySection title="Welcome offer and the email record we keep">
        <p>
          New accounts get a one-time welcome code for {STORE_CONFIG.welcomeOfferPercentOff}% off one order,
          one per email address (see our <Link href="/policies/terms">terms</Link>). To stop the same person
          claiming it again, for fraud and abuse prevention, we keep a scrambled (one-way hashed) record of the
          email address. It can&apos;t be turned back into your email address. We keep it even after your
          account is deleted.
        </p>
      </PolicySection>

      <PolicySection title="How long we keep it">
        <p>
          We keep order records for {BUSINESS_FACTS.recordRetentionYears} years. After that, we delete them
          unless you have ordered from us or been in touch within the past year. Account details, reviews, password reset
          records and your email list sign-up stay until you ask us to delete them (the scrambled email record
          above is the exception). The scrambled security
          records that slow down repeated attempts are cleared after a short time.
        </p>
      </PolicySection>

      <PolicySection title="Seeing, fixing and deleting your information">
        <PolicyList>
          <li>
            <strong className={strong}>See it:</strong> sign in and open your{" "}
            <Link href="/account">account page</Link> to see your orders and store credit. For anything
            else we hold about you, use our <Link href="/contact?topic=account">contact form</Link> and we will send it to you.
          </li>
          <li>
            <strong className={strong}>Fix it:</strong> use our <Link href="/contact?topic=account">contact form</Link> to tell us what is wrong and what it
            should say, and we will correct it.
          </li>
          <li>
            <strong className={strong}>Delete it:</strong> use our <Link href="/contact?topic=account">contact form</Link>, writing from the email address you used with us,
            to ask us to delete your information. There is no delete button on the site. We answer privacy requests within{" "}
            {BUSINESS_FACTS.privacyRequestTime}. We will confirm it is you, then delete your account,
            your sign-in profile, your reviews, any password reset records and your email list sign-up (so you leave our newsletter list).
          </li>
        </PolicyList>
        <p>
          What we can&apos;t delete right away: records we keep for tax and accounting. That mostly means order records (your
          name, shipping address, what you bought and what you paid), which we keep for {BUSINESS_FACTS.recordRetentionYears}{" "}
          years. We keep those, but we take them off your account. Stripe and the carriers
          keep their own records under their own policies.
        </p>
        <p>
          We also keep the scrambled email record described above, so the welcome offer can&apos;t be claimed
          twice.
        </p>
        <p>You will not be treated differently for asking.</p>
      </PolicySection>

      <PolicySection title="Marketing email">
        <p>
          We send marketing emails (promotions, new arrivals and our newsletter) to people who joined our list or
          created an account. Every marketing email will have an unsubscribe link, and you can also use our{" "}
          <Link href="/contact?topic=account">contact form</Link> at any time and we will take you off. We use Klaviyo
          to store our email list and send these emails, and Klaviyo handles the unsubscribe link. Order and
          account emails (receipts, shipping updates, password and sign-in codes, return labels) are not
          marketing, so you will still get those. We do not send text messages.
        </p>
      </PolicySection>

      <PolicySection title="Children">
        <p>
          We sell clothes for kids and babies, but we sell them to adults. This site is not directed to
          children under 13, and we do not knowingly collect information from them. If you are a parent or
          guardian and think a child has given us information, use our <Link href="/contact?topic=account">contact form</Link> and we will delete it.
        </p>
      </PolicySection>

      <PolicySection title="Security">
        <p>
          We use well-known services and encrypted connections to protect your information. Payment is
          handled on Stripe&apos;s page, not ours. No system is perfectly secure, so we can&apos;t promise
          absolute security. If a data breach affects your information, we will tell you as the law requires.
        </p>
      </PolicySection>

      <PolicySection title="Where we ship, and where your data goes">
        <p>
          We sell to customers in the United States only. Our service providers may process information
          in the United States.
        </p>
      </PolicySection>

      <PolicySection title="Changes">
        <p>
          If we change this policy, we will update the date at the top of this page. For a big change,
          such as a new way of using your information, we will also put a notice on the site before it
          takes effect.
        </p>
      </PolicySection>

      <PolicySection title="Contact">
        <p>
          Use our <Link href="/contact?topic=account">contact form</Link>.
        </p>
      </PolicySection>
    </PolicyPage>
  );
}
