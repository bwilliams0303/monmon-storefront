import Link from "next/link";
import { BrandPhoto } from "@/components/brand-photo";
import { ProductImage } from "@/components/product-image";
import { fitAndFabricRows } from "@/lib/catalog/audience-content";
import { AUDIENCES, type AudienceSlug } from "@/lib/catalog/shop";
import type { CatalogImage } from "@/lib/catalog/types";

/** "Fit & fabric": a photo beside a Linen panel with labelled rows. */
export function FitAndFabric({ audience, sizes }: { audience: AudienceSlug; sizes: string[] }) {
  const rows = fitAndFabricRows(audience, sizes);
  return (
    <section aria-labelledby="fit-fabric-heading" className="container-page pt-24 sm:pt-26">
      <div className="flex flex-wrap bg-linen">
        <BrandPhoto
          name="fitFabric"
          sizes="(min-width: 1024px) 600px, 100vw"
          className="min-h-72 flex-[1_1_460px] sm:min-h-[420px]"
        />
        <div className="flex flex-[1_1_420px] flex-col gap-6 px-6 py-10 sm:px-12 sm:py-14">
          <h2 id="fit-fabric-heading" className="heading-serif text-[clamp(2.25rem,1.6rem+2.4vw,3.5rem)] leading-none">
            Fit &amp; fabric
          </h2>
          <dl className="flex flex-col text-[15px]">
            {rows.map((row) => (
              <div key={row.label} className="border-t border-olive py-4 last:border-b">
                <dt className="text-small text-stone">{row.label}</dt>
                <dd>
                  {row.value}
                  {row.note ? <span className="block text-stone">{row.note}</span> : null}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}

/**
 * "Complete the family set": the other audiences, each a square tile showing the first product
 * photo from that audience's page.
 */
export function CompleteTheSet({
  audience,
  available,
  covers,
}: {
  audience: AudienceSlug;
  /** Audience slugs that have a collection; tiles for missing ones are left out. */
  available: ReadonlySet<string>;
  /** Each audience's photo, by slug; a tile without one shows the empty photo panel. */
  covers: ReadonlyMap<string, CatalogImage>;
}) {
  const others = AUDIENCES.filter((a) => a.slug !== audience && available.has(a.slug));
  if (others.length === 0) return null;
  return (
    <section aria-labelledby="family-set-heading" className="container-page pt-24 sm:pt-26">
      <h2 id="family-set-heading" className="heading-serif text-[clamp(2.25rem,1.6rem+2.4vw,3.5rem)] leading-none">
        Complete the family set
      </h2>
      <p className="mt-3 max-w-xl text-stone">Same prints, made to match, baby to adult.</p>
      <ul className="mt-9 flex flex-wrap gap-x-5 gap-y-10 border-t border-olive pt-8">
        {others.map((other) => (
          <li key={other.slug} className="flex-[1_1_260px]">
            <Link href={`/collections/${other.slug}`} className="group block">
              <div className="photo-frame aspect-square">
                {covers.has(other.slug) ? (
                  <ProductImage
                    image={covers.get(other.slug)!}
                    sizes="(min-width: 1024px) 400px, 100vw"
                    alt="" // the label under it names the link
                  />
                ) : null}
              </div>
              <span className="mt-3 flex items-baseline justify-between">
                <span className="font-display text-[30px] font-medium leading-tight text-olive group-hover:underline">
                  {other.label}
                </span>
                <span className="text-small text-moss">Shop</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
