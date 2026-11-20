import type { Metadata } from "next";
import Link from "next/link";
import { PageTitleBand } from "@/components/page-title-band";
import { SizeGuideTabs } from "@/components/size-guide-tabs";

export const metadata: Metadata = {
  title: "Size guide",
  description: "Garment measurements for women, men, kids, baby and dog bandanas, in inches and centimeters.",
  alternates: { canonical: "/help/size-guide" },
};

export default function SizeGuidePage() {
  return (
    <>
      <PageTitleBand
        title="Find the right fit for everyone."
        intro="These are garment measurements, taken from the pajamas themselves. For the best fit, lay a pair of pajamas you love flat and compare."
        breadcrumbs={[{ href: "/", label: "Home" }, { label: "Size guide" }]}
      />

      <article className="container-page pb-20 pt-10 sm:pb-28 sm:pt-12">
        <section>
          <SizeGuideTabs />
        </section>

        <section className="mt-12 flex flex-col items-start gap-5 border-t border-line pt-10 sm:mt-16">
          <p className="text-body text-stone">
            Wrong size? We offer{" "}
            <Link href="/policies/returns" className="link-inline-loose">
              easy exchanges for store credit
            </Link>
            .
          </p>
          <Link href="/collections/all" className="btn-primary">
            Shop all
          </Link>
        </section>
      </article>
    </>
  );
}
