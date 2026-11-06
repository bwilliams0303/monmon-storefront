import Link from "next/link";
import { BrandPhoto } from "@/components/brand-photo";

/** Morning: Warm White, plenty of room, the family photo full width and one large line. */
export function MorningClose() {
  return (
    <section aria-labelledby="morning-heading" className="bg-warm-white pb-20 sm:pb-32">
      <BrandPhoto
        name="madeToMatch"
        sizes="100vw"
        className="h-[360px] w-full sm:h-[520px] lg:h-[640px]"
      />
      <div className="container-page mt-12 flex flex-col items-start gap-6 sm:mt-20 sm:items-center sm:text-center">
        <h2
          id="morning-heading"
          className="heading-serif text-[clamp(2.5rem,1rem+5.6vw,5.5rem)] leading-[1.02] sm:max-w-[14em]"
        >
          Made to match, baby to adult.
        </h2>
        <Link href="/about" className="link-caps inline-flex min-h-11 items-center">
          Our story
        </Link>
      </div>
    </section>
  );
}
