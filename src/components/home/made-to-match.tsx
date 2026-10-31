import Link from "next/link";
import { BrandPhoto } from "@/components/brand-photo";
import { ProductImage } from "@/components/product-image";
import type { PrintSummary } from "@/lib/catalog/types";

const THUMB_COUNT = 4;

export function MadeToMatch({ prints }: { prints: PrintSummary[] }) {
  const thumbs = prints.flatMap((p) => (p.image ? [{ slug: p.slug, image: p.image }] : [])).slice(0, THUMB_COUNT);

  return (
    <section aria-labelledby="match-heading" className="mt-16 bg-linen sm:mt-28">
      <div className="mx-auto flex max-w-[1280px] flex-wrap">
        <BrandPhoto
          name="madeToMatch"
          sizes="(min-width: 1280px) 640px, (min-width: 1024px) 50vw, 100vw"
          className="min-h-[360px] flex-[1_1_520px] sm:min-h-[560px]"
        />
        <div className="flex flex-[1_1_420px] flex-col justify-center gap-[18px] px-4 py-14 sm:px-14 sm:py-[72px]">
          <p className="label-caps">Made to match</p>
          <h2 id="match-heading" className="heading-serif text-[32px] sm:text-[40px]">
            Finished alike, in every size
          </h2>
          <p className="max-w-[420px] text-stone">
            A scalloped round collar for her, a notch collar for him, the same collars in miniature for the kids,
            and a soft zip romper for the baby.
          </p>
          {thumbs.length > 0 ? (
            <ul className="mt-2 flex gap-3">
              {thumbs.map(({ slug, image }) => (
                <li key={slug} className="photo-frame size-[72px] bg-oat">
                  <ProductImage image={image} alt="" sizes="72px" />
                </li>
              ))}
            </ul>
          ) : null}
          <Link href="/collections/all" className="link-caps mt-2 self-start">
            Shop this look
          </Link>
        </div>
      </div>
    </section>
  );
}
