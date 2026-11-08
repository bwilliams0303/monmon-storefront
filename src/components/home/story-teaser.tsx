import Link from "next/link";
import { BrandPhoto } from "@/components/brand-photo";

/**
 * The close of the home page: a calm Warm White section with a small picture beside a short
 * piece of the About page's story, and a link to the rest. The words are the owner's own, taken
 * word for word from src/app/about/page.tsx. The picture is the About page's `about` photo slot.
 * Phones: the picture, then the text.
 */
export function StoryTeaser() {
  return (
    <section
      aria-labelledby="story-heading"
      className="container-page flex flex-col gap-8 border-t border-line pb-20 pt-16 sm:flex-row sm:items-center sm:gap-14 sm:pb-32 sm:pt-28"
    >
      <BrandPhoto
        name="about"
        sizes="(min-width: 640px) 320px, 100vw"
        className="aspect-[4/3] w-full shrink-0 sm:aspect-[4/5] sm:w-[320px]"
      />
      <div className="flex max-w-[34rem] flex-col items-start gap-4">
        <p className="label-caps">Our story</p>
        <h2 id="story-heading" className="heading-serif text-[clamp(2rem,1.4rem+2vw,2.75rem)]">
          It started with our daughter.
        </h2>
        <p className="text-body text-moss">
          She&apos;s the little lemon in our logo. When I looked for matching pajamas for our family, nothing felt like
          us. So I made them.
        </p>
        <Link href="/about" className="link-caps inline-flex min-h-11 items-center">
          Learn more
        </Link>
      </div>
    </section>
  );
}
