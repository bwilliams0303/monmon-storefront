import Link from "next/link";
import { BrandPhotoStack } from "@/components/brand-photo-stack";
import { DETAILS_COPY } from "@/lib/details-content";

const { hero, fabric } = DETAILS_COPY;
const { compare } = fabric;

/**
 * After the print bands, on Warm White: "Softer, the whole way through." with the /details page's
 * comparison of viscose from bamboo, cotton and synthetics (words from details-content.ts, whose
 * tests lock them), beside a stack of fabric photo prints (the top one links to the fabric part of
 * /details), and a link to the whole page. The
 * viscose column is the highlighted one. On phones each row's label sits above its three cells.
 */
export function Details() {
  return (
    <section
      aria-labelledby="details-heading"
      className="overflow-x-clip border-t border-line bg-linen py-16 sm:py-24 lg:py-28"
    >
      <div className="container-page grid items-center gap-12 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:gap-20">
        <div>
          <h2
            id="details-heading"
            className="heading-serif text-[clamp(2.5rem,1.2rem+4.6vw,5.5rem)] leading-[0.98] tracking-[-0.01em]"
          >
            {hero.headline}
          </h2>
          <p className="mt-5 max-w-[34em] text-lead text-stone">{fabric.intro}</p>

          <table className="mt-8 w-full border-collapse text-left">
            <caption className="sr-only">{compare.heading}</caption>
            <thead className="max-md:block">
              <tr className="max-md:grid max-md:grid-cols-3">
                <td className="max-md:hidden" />
                {compare.columns.map((column, i) => (
                  <th
                    key={column.name}
                    scope="col"
                    className={`border-t-2 px-3 pb-2 pt-4 align-bottom font-display text-h4 font-medium text-olive ${
                      i === 0 ? "border-olive bg-warm-white" : "border-line-strong"
                    }`}
                  >
                    {column.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="max-md:block">
              {compare.rows.map((row, r) => (
                <tr key={row} className="max-md:grid max-md:grid-cols-3">
                  <th
                    scope="row"
                    className="w-[20%] border-t border-line py-4 pr-3 align-top text-small font-medium text-stone max-md:col-span-full max-md:pb-2"
                  >
                    {row}
                  </th>
                  {compare.columns.map((column, i) => (
                    <td
                      key={column.name}
                      className={`border-t border-line px-3 py-4 align-top text-small text-moss max-md:border-t-0 max-md:pt-0 ${
                        i === 0 ? "bg-warm-white" : ""
                      }`}
                    >
                      {column.values[r]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>

          <Link
            href="/details"
            className="mt-6 inline-flex min-h-11 items-center text-lead text-olive underline decoration-1 underline-offset-[6px] hover:decoration-2"
          >
            In the details
          </Link>
        </div>

        <BrandPhotoStack
          slot="detailFabric"
          label="Fabric photos"
          caption={fabric.heading}
          href="/details#fabric"
          stagger={750}
          className="w-full"
        />
      </div>
    </section>
  );
}
