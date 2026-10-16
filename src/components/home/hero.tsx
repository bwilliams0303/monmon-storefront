import Link from "next/link";
import { BrandPhoto } from "@/components/brand-photo";
import { SEASON_LABEL } from "@/lib/catalog/shop";

export function Hero() {
  return (
    <section className="relative flex min-h-[520px] items-end sm:min-h-[640px]">
      <div className="absolute inset-0">
        <BrandPhoto name="homeHero" sizes="100vw" priority className="h-full w-full" />
      </div>
      <div className="container-page relative w-full pb-6 pt-40 sm:pb-[72px] sm:pt-16">
        <div className="max-w-[520px] bg-warm-white/[0.94] p-6 sm:p-10 sm:pb-11">
          <p className="label-caps">{SEASON_LABEL}</p>
          <h1 className="heading-serif mt-3.5 text-[38px] leading-[1.08] sm:text-[52px]">
            Matching pajamas for slow mornings
          </h1>
          <p className="mt-4 text-[17px] text-stone">
            Soft bamboo, made to match. From baby to grown-ups.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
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
