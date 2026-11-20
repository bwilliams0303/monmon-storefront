import { Breadcrumbs } from "@/components/breadcrumbs";

/**
 * The Hedgerow page frame for shop and content pages: an Olive Deep band under the sticky header
 * with a big Cormorant title (the page's h1), an optional one-line intro and an optional slot on
 * the right (an item count, say). Everything below it sits on light surfaces. Warm White and
 * On-Olive Muted text on Olive Deep both pass the contrast tests.
 *
 * `children` render under the intro and must be readable on Olive Deep (use `tone="dark"` on the
 * shared notes).
 */
export function PageTitleBand({
  title,
  intro,
  breadcrumbs,
  aside,
  headingId,
  children,
}: {
  title: string;
  intro?: string | null;
  breadcrumbs?: { href?: string; label: string }[];
  aside?: React.ReactNode;
  /** Gives the h1 an id and lets script focus it (the cart moves focus here after a change). */
  headingId?: string;
  children?: React.ReactNode;
}) {
  return (
    <section className="bg-olive-deep text-on-olive">
      <div className="container-page pb-10 pt-6 sm:pb-14">
        {breadcrumbs ? <Breadcrumbs items={breadcrumbs} tone="dark" /> : null}
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 pt-8 sm:pt-10">
          <div className="min-w-0 flex-1 basis-80">
            <h1
              id={headingId}
              tabIndex={headingId ? -1 : undefined}
              className={`break-words font-display text-[clamp(2.75rem,1.7rem+4.6vw,5.25rem)] font-medium leading-[1] tracking-[-0.01em] text-on-olive${headingId ? " focus:outline-none" : ""}`}
            >
              {title}
            </h1>
            {intro ? <p className="mt-4 max-w-xl text-lead text-on-olive-muted">{intro}</p> : null}
            {children}
          </div>
          {aside ? <div className="text-small text-on-olive-muted">{aside}</div> : null}
        </div>
      </div>
    </section>
  );
}
