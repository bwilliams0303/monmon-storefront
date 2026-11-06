import Link from "next/link";
import { BrandPhoto } from "@/components/brand-photo";

/**
 * Phones: the photo on top (4:5, never taller than 60svh), the text on the page below it.
 * From sm up: the card sits over the photo, as in the mockup.
 */
export function Hero() {
  return (
    <section className="relative sm:flex sm:min-h-[640px] sm:items-end">
      <div className="max-sm:aspect-[4/5] max-sm:max-h-[60svh] sm:absolute sm:inset-0">
        <BrandPhoto name="homeHero" sizes="100vw" priority noteOnRight className="h-full w-full" />
      </div>
      <div className="container-page relative w-full pb-10 pt-8 sm:pb-[72px] sm:pt-16">
        <div className="sm:max-w-[520px] sm:bg-warm-white/[0.94] sm:p-10 sm:pb-11">
          {/* No season label here: the guide says to lead with how it feels, not the season. */}
          <h1 className="heading-serif text-[38px] leading-[1.08] sm:text-[52px]">
            Matching pajamas for slow mornings
          </h1>
          <p className="mt-4 text-[17px] text-stone">
            Smooth viscose from bamboo, made to match, baby to adult.
          </p>
          <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <Link href="/collections/all" className="btn-primary">
              Shop family sets
            </Link>
            <Link href="/collections/women" className="btn-secondary">
              Shop women
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
