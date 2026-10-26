import type { Metadata } from "next";
import { Benefits } from "@/components/home/benefits";
import { BrandNote } from "@/components/home/brand-note";
import { Details } from "@/components/home/details";
import { Hero } from "@/components/home/hero";
import { MadeToMatch } from "@/components/home/made-to-match";
import { Prints } from "@/components/home/prints";
import { getActiveProducts, getPrintSummaries } from "@/lib/catalog/queries";
import { SITE_DESCRIPTION, SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: { absolute: SITE_NAME },
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: { title: SITE_NAME, description: SITE_DESCRIPTION, url: "/" },
};

const FAVORITES_COUNT = 3;

export default async function HomePage() {
  const prints = await getPrintSummaries();
  // Only needed when no prints are set up, so the section is never empty.
  const favorites = prints.length === 0 ? await getActiveProducts({ limit: FAVORITES_COUNT }) : [];

  return (
    <>
      <Hero />
      <Benefits />
      <Prints prints={prints} favorites={favorites} />
      <Details />
      <MadeToMatch prints={prints} />
      <BrandNote />
    </>
  );
}
