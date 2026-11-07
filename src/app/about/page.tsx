import type { Metadata } from "next";
import Link from "next/link";
import { BrandPhoto } from "@/components/brand-photo";
import { FamilyIcon, MoonIcon, ShirtIcon } from "@/components/icons";
import { JoinList } from "@/components/join-list";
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
    body: "Sizes from baby to adult, so the whole family can wake up matching.",
  },
  {
    title: "Silky-soft to the touch",
    Icon: MoonIcon,
    body: "Adult and baby sets in viscose from bamboo: silky-soft and breathable through the night.",
  },
  {
    title: "Small batches",
    Icon: ShirtIcon,
    body: "A few quiet prints each season, made in limited runs.",
  },
];

export default function AboutPage() {
  return (
    <article className="container-page pb-20 pt-12 sm:pb-28 sm:pt-[72px]">
      <section className="flex flex-wrap items-center gap-8 lg:gap-12">
        <BrandPhoto
          name="about"
          sizes="(min-width: 1024px) 50vw, 100vw"
          className="min-h-[360px] flex-[1_1_460px] sm:min-h-[520px]"
        />
        <div className="flex flex-[1_1_420px] flex-col gap-4">
          <p className="label-caps">Our story</p>
          <h1 className="heading-serif text-[40px] sm:text-[52px]">It started with our daughter.</h1>
          <p className="text-body text-moss">She&apos;s the little lemon in our logo.</p>
          <p className="text-body text-stone">
            I wanted her to grow up with slow mornings, soft pajamas and the quiet beauty of the Asian design I grew up
            with: simple lines, soft colors, and details that feel peaceful.
          </p>
          <p className="text-body text-stone">
            When I looked for matching pajamas for our family, nothing felt like us. So I made them. That&apos;s the
            feeling behind every {SITE_NAME} print, and I hope your family feels it, too.
          </p>
          {/* TODO (owner): confirm which sets are viscose from bamboo. */}
          <p className="text-body text-stone">
            Our adult and baby sets are made from viscose from bamboo, silky-soft against the skin and
            comfortable enough for every night. Sizes run from baby to adult, so the whole family can match.
          </p>
          <p className="text-body text-moss">
            Because the best part of the season isn&apos;t the photo. It&apos;s the slow mornings together.
          </p>
          <p className="text-small text-stone">— {FOUNDER_NAME}, founder</p>
        </div>
      </section>

      <section aria-labelledby="mission-label" className="mx-auto mt-16 text-center sm:mt-[104px]">
        <p id="mission-label" className="label-caps">
          Our mission
        </p>
        <p className="heading-serif mx-auto mt-4 max-w-[760px] text-balance text-[26px] leading-snug sm:text-[34px]">
          To make matching family pajamas easy: soft enough for every night, sized from baby to adult.
        </p>
      </section>

      <section className="mt-16 sm:mt-[104px]">
        <ul className="grid gap-10 sm:grid-cols-3 sm:gap-8">
          {PILLARS.map((pillar) => (
            <li key={pillar.title} className="flex flex-col items-start gap-3">
              {/* Sage line icons: the footer logo is this page's one lemon (style guide rule 2). */}
              <pillar.Icon size={28} className="text-sage" />
              <h2 className="heading-serif text-[26px]">{pillar.title}</h2>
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
          <Link href="/collections/all" className="btn-secondary">
            Shop all
          </Link>
          <p className="text-body text-stone">
            Questions? <Link href="/contact" className="text-olive underline underline-offset-2 hover:text-olive-deep">Contact us</Link>.
          </p>
        </div>
      </section>
    </article>
  );
}
