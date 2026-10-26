import Link from "next/link";
import { FullLogo } from "@/components/brand/logo";
import { FOOTER_COLUMNS } from "@/lib/nav";
import { BUSINESS_FACTS, isPlaceholder } from "@/lib/policies/business-facts";

/**
 * Linen footer: the full logo and the tagline on the left, three short link columns, and a
 * hairline over the copyright line (legal name and contact email, from BUSINESS_FACTS). No street
 * address or location here, per the owner's rule; the mailing address lives on the Terms page only.
 * The footer is on every page, so a fact still in [brackets] is left out (the store name stands in
 * for the legal name) rather than shown; the policy pages show the brackets on purpose.
 */
export function SiteFooter() {
  const ownerName = isPlaceholder(BUSINESS_FACTS.legalName) ? BUSINESS_FACTS.storeName : BUSINESS_FACTS.legalName;
  const contactEmail = isPlaceholder(BUSINESS_FACTS.contactEmail) ? null : BUSINESS_FACTS.contactEmail;
  return (
    <footer className="bg-linen">
      <div className="container-page flex flex-wrap gap-x-10 gap-y-12 pb-10 pt-16">
        <div className="flex flex-[2_1_260px] flex-col gap-4">
          <Link href="/" aria-label="Mon Mon, home" className="self-start">
            <FullLogo className="h-auto w-[132px]" />
          </Link>
          <p className="max-w-[280px] text-small text-stone">Made for slow mornings and soft nights.</p>
        </div>
        {FOOTER_COLUMNS.map((column) => (
          <nav key={column.title} aria-label={`${column.title} links`} className="flex-[1_1_160px]">
            <h2 className="label-caps">{column.title}</h2>
            <ul className="mt-3 space-y-0.5 text-small">
              {column.links.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="inline-flex min-h-9 items-center text-moss underline-offset-4 hover:text-olive hover:underline"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="container-page">
        <p className="border-t border-line pb-8 pt-5 text-label text-stone">
          &copy; {new Date().getFullYear()} {ownerName}
          {contactEmail && (
            <>
              {" "}
              &middot;{" "}
              <a href={`mailto:${contactEmail}`} className="underline underline-offset-4 hover:text-olive">
                {contactEmail}
              </a>
            </>
          )}
        </p>
      </div>
    </footer>
  );
}
