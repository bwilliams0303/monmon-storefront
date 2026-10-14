import type { ReactNode } from "react";
import { BUSINESS_FACTS } from "@/lib/policies/business-facts";

/** Shared frame for the policy pages: one h1, "last updated" line, and readable line length. */
export function PolicyPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="mx-auto max-w-[65ch]">
      <h1 className="heading-serif text-4xl">{title}</h1>
      <p className="label-caps mt-3">
        Effective {BUSINESS_FACTS.effectiveDate}
      </p>
      <div className="mt-8 space-y-8 text-base leading-6 text-ink-900 [&_a]:text-sage-700 [&_a]:underline [&_a]:underline-offset-2">{children}</div>
    </article>
  );
}

/** An h2 with body text. Pass `children` as paragraphs or a list. */
export function PolicySection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold text-ink-900">{title}</h2>
      {children}
    </section>
  );
}

export function PolicyList({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-1.5 pl-6">{children}</ul>;
}
