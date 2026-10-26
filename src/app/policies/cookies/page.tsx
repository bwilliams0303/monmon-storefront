import type { Metadata } from "next";
import Link from "next/link";
import { SITE_COOKIES } from "@/lib/policies/cookies";
import { BUSINESS_FACTS } from "@/lib/policies/business-facts";
import { PolicyList, PolicyPage, PolicySection } from "../policy-page";

// TODO (before launch): have this reviewed by a lawyer before launch; this is starter text, not
// legal advice.
// The cookie table is built from SITE_COOKIES (src/lib/policies/cookies.ts), whose names and
// lifetimes are imported from the code that sets the cookies. A unit test fails if a new cookie
// constant is added and not listed.
// DECISION (made with the owner): no cookie consent banner. Only strictly necessary cookies are
// used and the store sells to the US only, where no prior consent is required for them. If an
// analytics, advertising or other optional cookie or tracker is ever added, this page, the Privacy
// policy and the banner decision must all change BEFORE it ships.

export const metadata: Metadata = {
  title: "Cookie policy",
  description: `The cookies ${BUSINESS_FACTS.storeName} sets, what each one is for, and how long it lasts.`,
  alternates: { canonical: "/policies/cookies" },
};

export default function CookiePolicyPage() {
  return (
    <PolicyPage
      title="Cookie policy"
      lead="Cookies are small files a website saves in your browser. We use only the ones the shop needs to work."
    >
      <PolicySection title="The cookies we set">
        <p>
          These are all the cookies this site sets itself. Each one is strictly necessary: without it, the
          cart, checkout or sign-in would not work.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-left text-small">
            <caption className="sr-only">Cookies set by this site</caption>
            <thead>
              <tr className="border-b border-line-strong">
                <th scope="col" className="py-2 pr-4 font-medium">
                  Name
                </th>
                <th scope="col" className="py-2 pr-4 font-medium">
                  What it is for
                </th>
                <th scope="col" className="py-2 font-medium">
                  How long it lasts
                </th>
              </tr>
            </thead>
            <tbody>
              {SITE_COOKIES.map((cookie) => (
                <tr key={cookie.name} className="border-b border-line align-top">
                  <th scope="row" className="py-3 pr-4 font-mono font-normal text-moss">
                    {cookie.name}
                  </th>
                  <td className="py-3 pr-4">{cookie.purpose}</td>
                  <td className="py-3">{cookie.lasts}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          All of them are kept out of reach of scripts on the page, are sent only to this site, and are
          sent only over a secure connection on the live site. Clearing your browser&apos;s cookies removes
          them. Your cart will be empty and you will be signed out.
        </p>
      </PolicySection>

      <PolicySection title="What we don't use">
        <p>
          We do not use analytics cookies, advertising cookies or social media trackers, so we don&apos;t
          show a cookie banner. If that ever changes, we will tell you here and ask for your OK first.
        </p>
      </PolicySection>

      <PolicySection title="Cookies from other companies">
        <p>Some pages you use are not on our site, and the companies that run them set their own cookies:</p>
        <PolicyList>
          <li>
            <strong>Stripe</strong>, on its checkout page where you pay. This also covers wallets such as
            Apple Pay and Google Pay when you use them there.
          </li>
          <li>
            <strong>Amazon Cognito</strong>, on the sign-in page, and <strong>Google</strong>, if you
            choose Sign in with Google.
          </li>
        </PolicyList>
        <p>
          Those cookies are set under their own policies, not ours. We don&apos;t control them or see them.
        </p>
      </PolicySection>

      <PolicySection title="More">
        <p>
          How we handle your information in general is in our{" "}
          <Link href="/policies/privacy">privacy policy</Link>. Questions about cookies? Email{" "}
          <a href={`mailto:${BUSINESS_FACTS.contactEmail}`}>{BUSINESS_FACTS.contactEmail}</a>.
        </p>
      </PolicySection>
    </PolicyPage>
  );
}
