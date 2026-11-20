import type { ReactNode } from "react";
import { PageTitleBand } from "@/components/page-title-band";
import { BUSINESS_FACTS } from "@/lib/policies/business-facts";

/**
 * Shared frame for the policy pages: the Hedgerow title band (the one h1, the lead line, the
 * "effective" date), then the policy text on Warm White in a narrow readable column.
 */
export function PolicyPage({ title, lead, children }: { title: string; lead?: string; children: ReactNode }) {
  return (
    <>
      <PageTitleBand
        title={title}
        intro={lead}
        breadcrumbs={[{ href: "/", label: "Home" }, { label: title }]}
        aside={`Effective ${BUSINESS_FACTS.effectiveDate}`}
      />
      <article className="container-page pb-20 pt-12 sm:pb-28 sm:pt-16">
        <div className="max-w-[760px] space-y-12 text-body text-moss [&_a]:text-olive [&_a]:underline [&_a]:underline-offset-2 [&_a:hover]:text-olive-deep [&_strong]:font-medium">
          {children}
        </div>
      </article>
    </>
  );
}

/** An h2 over an olive rule, with body text. Pass `children` as paragraphs or a list. */
export function PolicySection({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 space-y-4 border-t border-olive pt-6">
      <h2 className="heading-serif text-h3 sm:text-h2">{title}</h2>
      {children}
    </section>
  );
}

export function PolicyList({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-2 pl-6 marker:text-sage">{children}</ul>;
}
