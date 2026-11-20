import Link from "next/link";
import { BrandPhoto } from "@/components/brand-photo";
import { PhotoStack, type StackItem } from "@/components/stack/photo-stack";
import { brandPhotos, brandPhotoSrc, brandPhotoSrcSet } from "@/lib/brand-photos";

/**
 * A calm Linen section with a stack of photo prints (the `story` photos, shuffling like the print
 * stacks) beside a short piece of the About page's story, and a link to the rest. The words are
 * the owner's own, taken word for word from src/app/about/page.tsx. Phones: the stack, then the
 * text.
 */
export function StoryTeaser() {
  const items: StackItem[] = brandPhotos("story").map((photo) => ({
    key: `story-${photo.index}`,
    src: brandPhotoSrc(photo),
    srcSet: brandPhotoSrcSet(photo),
    width: photo.width,
    height: photo.height,
    alt: photo.alt,
    focus: photo.focus,
    href: "/about",
  }));

  return (
    <section aria-labelledby="story-heading" className="overflow-x-clip border-t border-line bg-warm-white">
      <div className="container-page flex flex-col items-center gap-8 pb-20 pt-16 sm:flex-row sm:gap-14 sm:pb-32 sm:pt-28">
        {items.length > 0 ? (
          <PhotoStack items={items} label="Our story photos" className="w-full shrink-0 sm:w-[26rem]" stagger={1500} />
        ) : (
          <BrandPhoto
            name="story"
            sizes="(min-width: 640px) 320px, 100vw"
            className="aspect-[4/3] w-full shrink-0 sm:aspect-[4/5] sm:w-80"
          />
        )}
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
      </div>
    </section>
  );
}
