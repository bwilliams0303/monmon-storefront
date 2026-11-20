import type { Metadata } from "next";
import Link from "next/link";
import { BrandPhotoStack } from "@/components/brand-photo-stack";
import { FamilyIcon, MoonIcon, ShirtIcon } from "@/components/icons";
import { JoinList } from "@/components/join-list";
import { PageTitleBand } from "@/components/page-title-band";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: "About",
  description: `${SITE_NAME} started with our daughter: matching pajamas in viscose from bamboo, inspired by Asian design and made to match, baby to adult.`,
  alternates: { canonical: "/about" },
};

const FOUNDER_NAME = "Kennedy Williams";

const PILLARS = [
  {
    title: "Made to match",
    Icon: FamilyIcon,
    body: "Sizes from baby to adult, so everyone you love can wake up matching.",
  },
  {
    title: "Smooth and soft to the touch",
    Icon: MoonIcon,
    body: "All our sets are viscose from bamboo: smooth, soft and breathable through the night.",
  },
  {
    title: "Small batches",
    Icon: ShirtIcon,
    body: "A few quiet prints each season, made in limited runs.",
  },
];

export default function AboutPage() {
  return (
    <>
      <PageTitleBand title="It started with our daughter." intro="She's the little lemon in our logo." />

      <article>
        {/* Warm White: the story beside a calm stack of the family's photo prints. */}
        <section aria-label="Our story" className="overflow-x-clip bg-warm-white">
          <div className="container-page grid items-start gap-12 py-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)] lg:gap-20 lg:py-24">
            <div className="flex max-w-[34rem] flex-col gap-5">
              <p className="text-lead text-stone">
                I wanted her to grow up with slow mornings, soft pajamas and the quiet beauty of the Asian design I grew
                up with: simple lines, soft colors, and details that feel peaceful.
              </p>
              <p className="text-lead text-stone">
                When I looked for matching pajamas for our family, nothing felt like us. So I made them. That&apos;s the
                feeling behind every {SITE_NAME} print, and I hope your family feels it, too.
              </p>
              <p className="text-lead text-stone">
                All our clothing is made from viscose from bamboo, smooth and soft against the skin and
                comfortable enough for every night. Sizes run from baby to adult, so everyone can match.
              </p>
              <p className="font-display text-[1.625rem] font-medium leading-[1.25] text-olive sm:text-[1.875rem]">
                Because the best part of the season isn&apos;t the photo. It&apos;s the slow mornings together.
              </p>
              <p className="text-small text-stone">— {FOUNDER_NAME}, founder</p>
            </div>
            <BrandPhotoStack
              slot="story"
              label="Our story photos"
              stagger={1500}
              className="mx-auto w-full max-w-[26rem] lg:max-w-none"
            />
          </div>
        </section>

        {/* Linen: the mission in one big line. */}
        <section aria-labelledby="mission-label" className="border-t border-line bg-linen py-16 sm:py-24">
          <div className="container-page">
            <p id="mission-label" className="text-small font-medium text-stone">
              Our mission
            </p>
            <p className="mt-4 max-w-[18em] font-display text-[clamp(2rem,1.1rem+3.4vw,4rem)] font-medium leading-[1.08] tracking-[-0.01em] text-olive">
              To make matching family pajamas easy: soft enough for every night, sized from baby to adult.
            </p>
          </div>
        </section>

        <section className="border-t border-line bg-warm-white pb-16 pt-12 sm:pb-24 sm:pt-16">
          <div className="container-page">
            <ul className="grid gap-x-10 sm:grid-cols-3">
              {PILLARS.map((pillar) => (
                <li key={pillar.title} className="flex flex-col items-start gap-3 border-t border-line-strong py-6">
                  {/* Sage line icons: the footer logo is this page's one lemon (style guide rule 2). */}
                  <pillar.Icon size={28} className="text-sage" />
                  <h2 className="font-display text-[1.625rem] font-medium leading-[1.15] text-olive">{pillar.title}</h2>
                  <p className="text-body text-stone">{pillar.body}</p>
                </li>
              ))}
            </ul>
            <JoinList
              placement="inline"
              heading={`Join the ${SITE_NAME} family`}
              intro="Be the first to know about new prints and market events."
            />
            <div className="mt-14 flex flex-wrap items-center gap-x-6 gap-y-3">
              <Link href="/collections/all" className="btn-primary">
                Shop all
              </Link>
              <p className="text-body text-stone">
                Questions? <Link href="/contact" className="link-inline">Contact us</Link>.
              </p>
            </div>
          </div>
        </section>
      </article>
    </>
  );
}
