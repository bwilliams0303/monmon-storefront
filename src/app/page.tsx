import type { Metadata } from "next";
import { MorningClose } from "@/components/home/morning-close";
import { NightHero } from "@/components/home/night-hero";
import { PrintBands } from "@/components/home/print-bands";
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
      <NightHero />
      <PrintBands prints={prints} favorites={favorites} />
      <MorningClose />
    </>
  );
}
