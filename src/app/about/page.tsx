import type { Metadata } from "next";
import Link from "next/link";
import { SITE_NAME } from "@/lib/site";

// A first draft, kept short on purpose. The owners will write the full story later; swap the
// photo frame for a real photo (a next/image inside .photo-frame fills it).

export const metadata: Metadata = {
  title: "About",
  description: `${SITE_NAME} is a small family business in Orem, Utah, making family sleepwear and baby basics.`,
  alternates: { canonical: "/about" },
};

export default function AboutPage() {
  return (
    <article className="mx-auto grid max-w-5xl gap-12 md:grid-cols-[5fr_6fr] md:items-center md:gap-20">
      <div aria-hidden="true" className="photo-frame aspect-[3/2] md:aspect-[4/5]" />

      <div className="max-w-[60ch]">
        <h1 className="heading-serif text-h2 sm:text-h1">About {SITE_NAME}</h1>
        <div className="mt-8 space-y-5 text-body text-moss">
          <p>We&apos;re a small family business in Orem, Utah.</p>
          <p>We make family sleepwear and baby basics.</p>
          <p>Matching sets for the whole family, made for slow mornings and soft nights.</p>
          <p>Thank you for being part of {SITE_NAME}.</p>
        </div>
        <Link href="/collections/all" className="btn-secondary mt-10">
          Shop all
        </Link>
      </div>
    </article>
  );
}
