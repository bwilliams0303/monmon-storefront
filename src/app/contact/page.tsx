import type { Metadata } from "next";
import { ContactForm } from "@/components/contact/contact-form";
import { PageTitleBand } from "@/components/page-title-band";
import { captchaConfig } from "@/lib/support/captcha";
import { prefillFromQuery } from "@/lib/support/schema";
import { issueFormToken } from "@/lib/support/token";

export const metadata: Metadata = {
  title: "Contact us",
  description: "Send us a message about an order, a return, sizing or anything else. We usually reply within 3–5 business days.",
  alternates: { canonical: "/contact" },
};

/**
 * The contact form. Reading `searchParams` makes the page render per request, so every visit gets
 * its own signed form token (the time-to-submit check) and Turnstile's site key is read at runtime.
 * Links from elsewhere can prefill it: /contact?order=MM-1497 and /contact?topic=account.
 * The support address is never on this page: messages are emailed server-side.
 */
export default async function ContactPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const captcha = captchaConfig();

  return (
    <>
      <PageTitleBand
        title="Contact us"
        intro="We usually reply within 3–5 business days."
        breadcrumbs={[{ href: "/", label: "Home" }, { label: "Contact us" }]}
      />
      <div className="container-page pb-20 pt-12 sm:pb-28 sm:pt-16">
        <div className="max-w-[640px] border-t border-olive pt-10">
          <ContactForm
            token={issueFormToken()}
            defaults={prefillFromQuery({ order: query.order, topic: query.topic })}
            turnstileSiteKey={captcha.provider === "turnstile" ? captcha.siteKey : null}
          />
        </div>
      </div>
    </>
  );
}
