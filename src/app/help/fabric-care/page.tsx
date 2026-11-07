import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Fabric & care",
  description: "What our pajamas are made of, how the kids' and baby sets are made, and how to care for them.",
  alternates: { canonical: "/help/fabric-care" },
};

const CARE_STEPS = [
  "Machine wash cold on a gentle cycle, inside out.",
  "Wash with similar colors.",
  "Use a mild detergent. No bleach or fabric softener.",
  "Hang or lay flat to dry, or tumble dry on low.",
  "If needed, iron on low heat.",
  "Always check the care label on each garment.",
];

export default function FabricCarePage() {
  return (
    <article className="container-page pb-20 pt-12 sm:pb-28 sm:pt-[72px]">
      <section className="flex max-w-[760px] flex-col gap-4">
        <p className="label-caps">Fabric &amp; care</p>
        <h1 className="heading-serif text-[40px] sm:text-[52px]">Made to feel good, every night.</h1>
        <p className="text-body text-moss">
          We chose our fabric for one reason: how it feels when you finally lie down at the end of the day.
        </p>
      </section>

      <section className="mt-16 max-w-[760px] sm:mt-[104px]">
        <h2 className="heading-serif text-[26px]">Viscose from bamboo</h2>
        {/* TODO (owner): confirm which sets are viscose from bamboo. */}
        <p className="mt-3 text-body text-stone">
          Our adult and baby sets are made from viscose from bamboo. It&apos;s soft, smooth on the skin and
          breathable, so the whole family can sleep comfortably.
        </p>
        <p className="mt-4">
          <Link href="/details#fabric" className="link-caps inline-flex min-h-11 items-center">
            See how it feels next to cotton and synthetics
          </Link>
        </p>
      </section>

      <section className="mt-16 max-w-[760px] sm:mt-[104px]">
        <h2 className="heading-serif text-[26px]">Made with little ones in mind</h2>
        <div className="mt-6 flex flex-col gap-8">
          <div>
            <h3 className="heading-serif text-[20px]">Kids&apos; sets (2T–5T)</h3>
            <p className="mt-2 text-body text-stone">
              Our kids&apos; sets are made from flame-resistant fabric, as required for children&apos;s sleepwear.
            </p>
          </div>
          <div>
            <h3 className="heading-serif text-[20px]">Baby rompers (Newborn–24M)</h3>
            <p className="mt-2 text-body text-stone">
              Our baby rompers are made to fit snugly. For your baby&apos;s safety, please choose their true size and
              don&apos;t size up. This garment is not flame resistant. Loose-fitting garments are more likely to
              catch fire.
            </p>
          </div>
        </div>
      </section>

      <section className="mt-16 max-w-[760px] sm:mt-[104px]">
        <h2 className="heading-serif text-[26px]">Caring for your Mon Mon</h2>
        <p className="mt-3 text-body text-moss">A little care keeps them feeling soft.</p>
        <ul className="mt-4 list-disc space-y-2 pl-5 text-body text-stone marker:text-sage">
          {CARE_STEPS.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ul>
      </section>

      <div className="mt-14 flex flex-wrap items-center gap-x-6 gap-y-3">
        <p className="text-body text-stone">
          Not sure which size?{" "}
          <Link href="/help/size-guide" className="text-olive underline underline-offset-2 hover:text-olive-deep">
            See our size guide
          </Link>
        </p>
        <Link href="/collections/all" className="btn-secondary">
          Shop all
        </Link>
      </div>
    </article>
  );
}
