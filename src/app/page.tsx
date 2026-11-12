import type { Metadata } from "next";
import { Details } from "@/components/home/details";
import { HolidayHero } from "@/components/home/holiday-hero";
import { PrintBands } from "@/components/home/print-bands";
import { StoryTeaser } from "@/components/home/story-teaser";
import { getActiveProducts, getPrintSummaries } from "@/lib/catalog/queries";
import { SITE_DESCRIPTION, SITE_NAME } from "@/lib/site";
import { DEFAULT_SHARE_IMAGES } from "@/lib/share-image";

export const metadata: Metadata = {
  title: { absolute: SITE_NAME },
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: { title: SITE_NAME, description: SITE_DESCRIPTION, url: "/", ...DEFAULT_SHARE_IMAGES },
};

const FAVORITES_COUNT = 3;

// Holiday hero until the end of December. Afterwards swap it for the everyday one in one line:
// import { NightHero } from "@/components/home/night-hero"; and render <NightHero /> instead.

export default async function HomePage() {
  const prints = await getPrintSummaries();
  // Only needed when no prints are set up, so the section is never empty.
  const favorites = prints.length === 0 ? await getActiveProducts({ limit: FAVORITES_COUNT }) : [];

  return (
    <>
      <HolidayHero />
      <PrintBands prints={prints} favorites={favorites} />
      <Details />
      <StoryTeaser />
    </>
  );
}
