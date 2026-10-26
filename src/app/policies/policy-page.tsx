import type { ReactNode } from "react";
import { BUSINESS_FACTS } from "@/lib/policies/business-facts";

/** Shared frame for the policy pages: one h1, a lead line, "effective" date, and a narrow readable column. */
export function PolicyPage({ title, lead, children }: { title: string; lead?: string; children: ReactNode }) {
  return (
    <article className="container-page pb-20 pt-12 sm:pb-28 sm:pt-[72px]">
      <div className="mx-auto max-w-[760px]">
        <h1 className="heading-serif text-[40px] sm:text-[52px]">{title}</h1>
        {lead ? <p className="mt-4 text-lead text-stone">{lead}</p> : null}
        <p className="label-caps mt-5">Effective {BUSINESS_FACTS.effectiveDate}</p>
        <div className="mt-12 space-y-12 text-body text-moss [&_a]:text-olive [&_a]:underline [&_a]:underline-offset-2 [&_a:hover]:text-olive-deep [&_strong]:font-medium">
          {children}
        </div>
      </div>
    </article>
  );
}

/** An h2 with body text. Pass `children` as paragraphs or a list. */
export function PolicySection({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 space-y-4">
      <h2 className="heading-serif text-h3">{title}</h2>
      {children}
    </section>
  );
}

export function PolicyList({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-2 pl-6 marker:text-sage">{children}</ul>;
}
