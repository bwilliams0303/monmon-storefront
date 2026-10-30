import type { Metadata } from "next";
import Link from "next/link";
import { SizeGuideTabs } from "@/components/size-guide-tabs";

export const metadata: Metadata = {
  title: "Size guide",
  description: "Garment measurements for women, men, kids, baby and dog bandanas, in inches and centimeters.",
  alternates: { canonical: "/help/size-guide" },
};

export default function SizeGuidePage() {
  return (
    <article className="container-page pb-20 pt-12 sm:pb-28 sm:pt-[72px]">
      <section className="flex max-w-3xl flex-col gap-4">
        <p className="label-caps">Size guide</p>
        <h1 className="heading-serif text-[40px] sm:text-[52px]">Find the right fit for everyone.</h1>
        <p className="text-body text-stone">
          These are garment measurements, taken from the pajamas themselves. For the best fit, lay a pair of pajamas you
          love flat and compare.
        </p>
      </section>

      <section className="mt-10 sm:mt-12">
        <SizeGuideTabs />
      </section>

      <section className="mt-12 flex flex-col items-start gap-5 sm:mt-16">
        <p className="text-body text-stone">
          Wrong size? We offer{" "}
          <Link href="/policies/returns" className="text-olive underline underline-offset-4 hover:text-olive-deep">
            easy exchanges for store credit
          </Link>
          .
        </p>
        <Link href="/collections/all" className="btn-secondary">
          Shop all
        </Link>
      </section>
    </article>
  );
}
