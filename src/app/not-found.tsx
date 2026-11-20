import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found" };

/** A calm Olive Deep panel: one line in Cormorant, the way back into the shop, and a link home. */
export default function NotFound() {
  return (
    <section className="bg-olive-deep text-on-olive">
      <div className="container-page py-20 sm:py-28">
        <h1 className="max-w-3xl break-words font-display text-[clamp(2.75rem,1.7rem+4.6vw,5.25rem)] font-medium leading-[1] tracking-[-0.01em] text-on-olive">
          Page not found
        </h1>
        <p className="mt-5 max-w-xl text-lead text-on-olive-muted">
          We couldn&apos;t find what you were looking for. Let&apos;s get you back on track, or{" "}
          <Link href="/contact" className="focus-night underline underline-offset-4 hover:text-on-olive">
            contact us
          </Link>{" "}
          if you need a hand.
        </p>
        <div className="mt-10 flex flex-wrap items-center gap-x-8 gap-y-4">
          <Link href="/collections/all" className="btn-lemon">
            Shop the prints
          </Link>
          <Link
            href="/"
            className="focus-night inline-flex min-h-11 items-center text-on-olive underline underline-offset-4 hover:text-on-olive-muted"
          >
            Back to the home page
          </Link>
        </div>
      </div>
    </section>
  );
}
