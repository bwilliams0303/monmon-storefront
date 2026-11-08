import Image from "next/image";
import Link from "next/link";

/**
 * The everyday home hero (the holiday one, holiday-hero.tsx, replaces it in page.tsx until the end of
 * December).
 *
 * "Lights down": the page starts at night. A full-width Olive Deep panel with a very large
 * headline, and the lemon (which holds a moon) rising off the right edge. The page lightens band
 * by band from here to the Warm White close. Breaks the 80/15/5 balance and the "small lemon"
 * rule on purpose; the owner approved this on 2026-11-07 (DESIGN.md).
 *
 * Phones: text first, then the lemon in its own strip below, so it never sits behind the words.
 * From lg up: the lemon is laid over the right of the panel, clear of the headline's column.
 * lemon-mark-large.png is the 320px lemon rebuilt at 1600px (flat colours, edges re-cut), so it
 * stays sharp at this size.
 */
export function NightHero() {
  return (
    <section className="relative flex flex-col overflow-hidden bg-olive-deep text-warm-white lg:min-h-[480px] xl:min-h-[520px]">
      <div className="container-page relative z-10 flex flex-col pb-4 pt-14 sm:pt-20 lg:flex-1 lg:justify-center lg:py-24">
        <h1 className="font-display text-[clamp(3.5rem,1.5rem+7.6vw,7.5rem)] font-medium leading-[0.96] tracking-[-0.01em] lg:max-w-[10.5em]">
          The whole family, in one print.
        </h1>
        <div className="mt-10 sm:mt-12">
          <Link href="/collections/all" className="btn-light btn-xl focus-visible:outline-warm-white">
            Shop Now
          </Link>
        </div>
      </div>
      <div
        aria-hidden="true"
        className="relative mt-6 h-[340px] sm:h-[460px] lg:absolute lg:inset-y-0 lg:right-0 lg:mt-0 lg:h-auto lg:w-[44%]"
      >
        <Image
          src="/brand/lemon-mark-large.png"
          alt=""
          width={1600}
          height={1710}
          priority
          unoptimized
          className="absolute -right-[22%] top-2 h-[135%] w-auto max-w-none sm:-right-[10%] lg:-right-[24%] lg:top-auto lg:-bottom-[12%] lg:h-[96%]"
        />
      </div>
    </section>
  );
}
