import type { Metadata } from "next";
import Link from "next/link";
import { PageTitleBand } from "@/components/page-title-band";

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
    <>
      <PageTitleBand
        title="Made to feel good, every night."
        intro="We chose our fabric for one reason: how it feels when you finally lie down at the end of the day."
        breadcrumbs={[{ href: "/", label: "Home" }, { label: "Fabric & care" }]}
      />

      <article className="container-page pb-20 pt-4 sm:pb-28">
        <section className="max-w-[760px] border-b border-line pb-12 pt-12 sm:pt-16">
          <h2 className="font-display text-[clamp(1.75rem,1.2rem+1.8vw,2.5rem)] font-medium leading-[1.1] text-olive">
            Viscose from bamboo
          </h2>
          <p className="mt-3 text-body text-stone">
            All our clothing is 95% viscose from bamboo, 5% spandex. It&apos;s soft, smooth on the skin and
            breathable, so everyone can sleep comfortably.
          </p>
          <p className="mt-4">
            <Link href="/details#fabric" className="link-caps inline-flex min-h-11 items-center">
              See how it feels next to cotton and synthetics
            </Link>
          </p>
        </section>

        <section className="max-w-[760px] border-b border-line py-12 sm:py-16">
          <h2 className="font-display text-[clamp(1.75rem,1.2rem+1.8vw,2.5rem)] font-medium leading-[1.1] text-olive">
            Made with little ones in mind
          </h2>
          <div className="mt-6 flex flex-col gap-8">
            <div>
              <h3 className="font-display text-[1.5rem] font-medium leading-[1.15] text-olive">
                Kids&apos; sets (2T–5T)
              </h3>
              <p className="mt-2 text-body text-stone">
                Our kids&apos; sets are 95% viscose from bamboo, 5% spandex and flame resistant. They are made to meet
                US children&apos;s sleepwear safety requirements, and the certificate is on file. They have a relaxed fit.
              </p>
            </div>
            <div>
              <h3 className="font-display text-[1.5rem] font-medium leading-[1.15] text-olive">
                Baby rompers (0–24M)
              </h3>
              <p className="mt-2 text-body text-stone">
                Our baby rompers are made to fit snugly. For your baby&apos;s safety, please choose their true size and
                don&apos;t size up. This garment is not flame resistant. Loose-fitting garments are more likely to
                catch fire.
              </p>
            </div>
          </div>
        </section>

        <section className="max-w-[760px] py-12 sm:py-16">
          <h2 className="font-display text-[clamp(1.75rem,1.2rem+1.8vw,2.5rem)] font-medium leading-[1.1] text-olive">
            Caring for your Mon Mon
          </h2>
          <p className="mt-3 text-body text-moss">A little care keeps them feeling soft.</p>
          <ul className="mt-4 list-disc space-y-2 pl-5 text-body text-stone marker:text-sage">
            {CARE_STEPS.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ul>
        </section>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-line pt-10">
          <p className="text-body text-stone">
            Not sure which size?{" "}
            <Link href="/help/size-guide" className="link-inline">
              See our size guide
            </Link>
          </p>
          <Link href="/collections/all" className="btn-primary">
            Shop all
          </Link>
        </div>
      </article>
    </>
  );
}
