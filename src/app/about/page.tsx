import type { Metadata } from "next";
import Link from "next/link";
import { BrandPhoto } from "@/components/brand-photo";
import { FamilyIcon, LeafIcon, ShirtIcon } from "@/components/icons";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: "About",
  description: `${SITE_NAME} is a small family business making matching sleepwear and baby basics for the whole family.`,
  alternates: { canonical: "/about" },
};

const PILLARS = [
  {
    title: "Made to match",
    Icon: FamilyIcon,
    body: "Every print comes in sizes from baby to adult, so the whole family can wear it together.",
  },
  {
    title: "Soft to the touch",
    Icon: LeafIcon,
    body: "Silky-soft sleepwear, made for comfortable nights.",
  },
  {
    title: "Small batches",
    Icon: ShirtIcon,
    body: "Three quiet prints a season, made in limited runs.",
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
          <h1 className="heading-serif text-[40px] sm:text-[52px]">Softer nights for the whole family</h1>
          <p className="text-body text-moss">
            We&apos;re a small family business. We make matching sleepwear so the whole family, from the baby
            up, can wind down together.
          </p>
          <p className="text-body text-stone">
            {SITE_NAME} makes matching sleepwear and baby basics with a calm, softly Asian-inspired feel.
            Silky-soft fabric, quiet prints, and a little collar that makes the kids look like tiny grown-ups.
          </p>
        </div>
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
