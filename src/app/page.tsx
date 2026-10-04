import type { Metadata } from "next";
import Link from "next/link";
import { ProductGrid } from "@/components/product-grid";
import { getActiveProducts } from "@/lib/catalog/queries";
import { SITE_DESCRIPTION, SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: { absolute: SITE_NAME },
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: { title: SITE_NAME, description: SITE_DESCRIPTION, url: "/" },
};

const FEATURED_COUNT = 4;

export default async function HomePage() {
  const featured = await getActiveProducts({ limit: FEATURED_COUNT });

  return (
    <>
      <section className="rounded-lg bg-neutral-100 px-6 py-16 text-center sm:py-24">
        <h1 className="text-3xl font-semibold tracking-tight text-neutral-900 sm:text-5xl">
          Clothing made to be lived in
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-neutral-700">{SITE_DESCRIPTION}</p>
        <Link
          href="/collections/all"
          className="mt-8 inline-block rounded-md bg-neutral-900 px-6 py-3 text-sm font-medium text-white hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
        >
          Shop all
        </Link>
      </section>

      <section aria-labelledby="featured-heading" className="mt-12">
        <h2
          id="featured-heading"
          className="mb-6 text-xl font-semibold tracking-tight text-neutral-900"
        >
          Featured
        </h2>
        <ProductGrid products={featured} headingLevel="h3" />
      </section>
    </>
  );
}
