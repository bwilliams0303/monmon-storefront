import type { Metadata } from "next";
import Link from "next/link";
import { FullLogo } from "@/components/brand/logo";
import { PrelaunchHome } from "@/components/prelaunch/prelaunch-home";
import { ProductGrid } from "@/components/product-grid";
import { getActiveProducts } from "@/lib/catalog/queries";
import { SITE_DESCRIPTION, SITE_NAME } from "@/lib/site";
import { isPrelaunch } from "@/lib/stage";

export const metadata: Metadata = {
  title: { absolute: SITE_NAME },
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: { title: SITE_NAME, description: SITE_DESCRIPTION, url: "/" },
};

const FEATURED_COUNT = 4;

export default async function HomePage() {
  // Prelaunch mode: the signup page, before anything reads the database.
  if (isPrelaunch()) return <PrelaunchHome />;

  const featured = await getActiveProducts({ limit: FEATURED_COUNT });

  return (
    <>
      <section className="flex flex-col items-center px-4 py-12 text-center sm:py-24">
        <FullLogo preload className="h-auto w-40 sm:w-52" />
        <h1 className="heading-serif mt-10 max-w-3xl text-4xl sm:text-6xl">
          Matching pajamas for the whole family
        </h1>
        <p className="mt-6 max-w-xl text-lg text-ink-600">
          Made for slow mornings and soft nights.
        </p>
        <Link href="/collections/all" className="btn-primary mt-12 inline-block">
          Shop the collection
        </Link>
      </section>

      <section aria-labelledby="featured-heading" className="mt-12 border-t border-line pt-12">
        <p className="label-caps">Featured</p>
        <h2 id="featured-heading" className="heading-serif mb-12 mt-2 text-3xl">
          Soft favorites
        </h2>
        <ProductGrid products={featured} headingLevel="h3" />
      </section>
    </>
  );
}
